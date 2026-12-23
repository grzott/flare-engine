# Flare Engine — Module API Specifications

> Living document. Update alongside code changes — divergence is a spec bug.
>
> Last refreshed against `packages/*/src/index.ts`: **2026-08-14**.
>
> Package sizes are not specified here. The enforced ceilings are the `bundleBytes` entries in
> [`.perf-baseline.json`](../../.perf-baseline.json), gated by `bun run check:perf-bytes`.

---

## Layer 0: Foundation

### `@flare-engine/math`

| API                                                           | Description                                                                                                                                          |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Vec2`                                                        | `{x,y}` object. Static methods: `add`, `sub`, `scale`, `normalize`, `scaleToLengthInto(dx, dy, length, out)`, `dot`, `cross`, `perp(v, out?)`, `crossSV(s, v, out?)`, `length`, `distance`, `lerp`, `rotate`, `angle`, `clampLength`, `turnVelocityTowardInto(vx, vy, dx, dy, maxStep, out)`. `vec2(x,y)` factory. Zero-alloc forms take an `out` param; the mandatory-`out` forms carry the `…Into` suffix. `scaleToLengthInto` is the direction of `(dx, dy)` scaled to `length` (zeros when `(dx, dy)` is shorter than 1e-6) and takes scalar components (not a Vec2) so callers avoid a temporary in hot paths. `perp` returns the (-y, x) perpendicular (90° clockwise in this engine's y-down screen space); `crossSV` is the scalar × vector cross product `s × v = (-s·y, s·x)`. `turnVelocityTowardInto` is zero-alloc homing steer (mandatory `out`): rotates velocity toward direction by at most `maxStep` radians, preserving speed. |
| `Rect`                                                        | AABB. `contains(point)`, `intersects(rect)`, `intersection`, `union`, `expand`, `center`, `fromPoints`                                               |
| `Circle`                                                      | Position + radius. `contains(point)`, `intersects(circle)`, `intersectsRect(rect)`                                                                   |
| `Transform2D`                                                 | Position (Vec2) + rotation (radians) + scale (Vec2). `localToWorld()`, `worldToLocal()`                                                              |
| `Mat3`                                                        | 3x3 on Float32Array. `multiply`, `translate`, `rotate`, `scale`, `invert`, `identity`                                                                |
| `Color`                                                       | RGBA. `lerp`, `toHex`, `fromHex`, `toSkColor`, `multiply`, `create`. OKLab/OKLCH: `toOklab`, `fromOklab`, `toOklch`, `fromOklch` (operates in linear sRGB; `fromOklab`/`fromOklch` clamp out-of-gamut results — round-trip exact only in-gamut). WCAG: `relativeLuminance`, `contrastRatio`. Distance: `deltaEOk`, `deltaEOkLab`. Types: `Oklab`, `Oklch`. |
| `clamp`, `lerp`, `inverseLerp`, `map`, `degToRad`, `radToDeg`, `approxEquals`, `wrap`, `pingPong`, `smoothStep`, `sign`, `angleDelta(a, b)`, `rotateTowards(cur, target, maxStep)` | Scalar utils. `angleDelta` returns shortest signed delta `a - b` wrapped to `[-π, π]` (branch form — exact ±π pass through unwrapped). `rotateTowards` rotates angle `cur` toward `target` by at most `maxStep` radians. Both are byte-identical to hand-rolled homing math. |
| `easings`                                                     | 32 functions (quad/cubic/quart/quint/sine/expo/circ/back/elastic/bounce In/Out/InOut + linear, step). Tree-shakeable named exports. |
| Random                                                        | `SeededRNG` class. Top-level `randomFloat(min, max)`, `randomInt(min, max)`, `randomVec2InRect(rect)`, `randomPointInCircle(cx, cy, r)`, `shuffle`, `choose`. Weighted: `weightedIndex(weights, roll01)` — cumulative-walk index from weight array; `weightedIndexBy<T>(items, weight, roll01)` — cumulative-walk index via accessor; `weightedPick<T>(items, weight, roll01)` — returns the item (allocating wrapper). Hash/seeded: `hashU32(seed)` — 32-bit integer avalanche hash: two rounds of xor-shift 16 and multiply by `0x45d9f3b`, then a final xor-shift 16, unsigned result (decorrelates adjacent seeds); `seededIndex(seed, count)` — stateless deterministic index in `[0, count)`. All `roll01` inputs expected in `[0, 1)`. `SeededRNG.getState(): number` / `setState(state)` expose the generator's entire state as one int32 — JSON-safe, so a save file or replay can resume the exact sequence. `setState` coerces to int32 exactly as the constructor coerces a seed. |
| Reward                                                        | Timed-window + capped-bonus scoring math. `cappedBonus(pay, frac, capFrac)` — `floor(pay × min(frac, capFrac))`, 0 for non-positive pay. `advanceWindowedStreak(prev, elapsed, lastT, windowSec)` — increments streak if within window, resets to 1 on gap (`lastT < 0` = no prior event). `windowExpired(elapsed, lastT, windowSec)` — true when window was open and has since lapsed. `remainingInWindow(awarded, capPerWindow)` — non-negative slots remaining in a rate-cap window. All pure, zero-alloc. |
| Intersection                                                  | `pointInRect`, `pointInCircle`, `rectVsRect`, `rectVsCircle`, `circleVsCircle`, `lineVsRect`, `lineVsCircle`, `rayVsRect`                            |
| Segment intersection | `segmentsIntersect(x1,y1,x2,y2,x3,y3,x4,y4): boolean` — includes collinear overlap. `segmentIntersection(...): Vec2 \| null` and `segmentIntersectionInto(..., out)` return **where** they cross, or `null` when there is no single point (missing, parallel, or collinear). `out` is left untouched on `null`. A zero-length segment lying on the other is a real hit and reports that point. |
| Curves | `bezier2` / `bezier3` / `catmullRom` (+ `…Into(…, out)` twins) sample a point at `t`, clamped to `[0, 1]`. `bezier2Length` / `bezier3Length` / `catmullRomLength(…, segments = 16)` approximate arc length by chord summation — always a slight **underestimate**. Control points are loose numbers, not `Vec2`, so `Float32Array`-held coordinates sample without temporaries. Catmull-Rom passes **through** `p1`/`p2`; `p0`/`p3` only set the tangents. |
| `argbToFloat4Into(out: Float32Array, argb: number)` | Unpacks a 32-bit `0xAARRGGBB` int (the `Color.toSkColor` format) into `out` as `[r, g, b, a]`, each 0–1: the layout Skia paints and `clear` take. Zero-alloc. Alpha is read unsigned, so a signed or unsigned int with the top bit set gives the same result. The one copy of this unpack: `render`, `render-web`, `react`, `assets` and shapes `argbTo` call it. |

**Implementation notes:**

- Vec2 as `{x, y}` objects — not class instances (avoids GC).
- `Rect` and `Circle` are type + static namespace objects, not classes.
- Float32Array for Mat3 (compatible with Skia matrix format).

### `@flare-engine/events`

| API                      | Description                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `EventEmitter<EventMap>` | `on`, `once`, `off`, `emit`, `removeAll`. Returns `Unsubscribe` function. A `once()` subscription is removed only through its `Unsubscribe`: `off(event, handler)` does not find it. |
| `Signal<T>`              | Single-event emitter. `add`, `remove`, `emit`, `once`. `emit()` iterates the handler set live, with no per-emit copy; a removal during an emit is deferred until it ends. A `once()` subscription is removed only through its `Unsubscribe`: `remove(handler)` does not find it. |

---

## Layer 1: Core Runtime

### `@flare-engine/core`

| API                | Description                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GameLoop`         | `start()`, `stop()`, `pause()`, `resume()`. Signals: `onUpdate(dt)`, `onFixedUpdate(fixedDt)`, `onLateUpdate(dt)`, `onPreRender()`, `onPostRender()`. `get alpha(): number` — post-step residual fraction in `[0, 1)` for physics interpolation; 0 when no fixed step configured. |
| `Clock`            | `elapsed`, `dt`, `fixedDt`, `fps`, `timescale`, `frame`. `schedule(delay, cb)`, `repeat(interval, cb)`                                               |
| `AppLifecycle`     | `onBackground`, `onForeground`, `onMemoryWarning` signals. `background()` / `foreground()` / `memoryWarning()` methods for the host to invoke. Dt capping on resume is owned by `GameLoop.resume()`. |
| `ScreenManager`    | Design resolution, scale modes: `FIT` (letterbox), `FILL` (crop), `STRETCH`. `resize(w, h, pixelRatio?)`, `setSafeAreaInsets(t, r, b, l)`. Exposes `safeArea: Rect`. |
| `CoroutineManager` | Generator-based. `start(gen) → CoroutineHandle { done, cancelled, failed, error, cancel() }`, `update(dt)`, `clear()`, `count`. `yield number` = wait seconds (scaled time), `yield undefined` = wait 1 frame, `yield Promise` = wait async. A numeric wait resumes on the first frame at or past its deadline; a numeric wait yielded right after it is shortened by that overshoot, so consecutive waits add up to what they asked for at any refresh rate. An overshoot at least as long as the next wait is dropped, so one long frame never ends two waits, and `yield 0` or less waits 1 frame. A coroutine ends exactly one of three ways — completed, `cancelled`, or `failed` — all imply `done`, and `cancelled`/`failed` are mutually exclusive. `cancel()` and `clear()` both set `cancelled = true` and close the generator, so its `finally` blocks run (a cancel issued from inside the running body is applied — and reports the same way — once the body next suspends; `clear()` is a cancel from every coroutine's point of view, e.g. on scene teardown). A rejected `yield Promise` is thrown into the generator: catch it to keep running (the next yield is dispatched as usual), or let it propagate and the coroutine ends with `failed = true` and `error` = what the generator threw (the rejection reason unless a `catch`/`finally` block threw something else). A synchronous throw in the body ends the coroutine the same way — `failed = true`, `error` = the thrown value — and does not escape `update()` or `start()`: the other coroutines in that `update()` still advance, and a body that throws before its first `yield` gives a handle that is already `done` and `failed` when `start()` returns. Failures are never re-raised as unhandled rejections — the handle is the only channel. Test `failed`, not `error`: a bare `reject()` rejects with `undefined`. |
| `Pool<T>`          | `acquire()`, `release(obj)`, `prewarm(count)`. Generic object pool. Optional `capacity` ctor option (via `PoolOptions`) — enforced ONLY by `tryAcquire(): T \| null` (returns null at cap, zero allocation); `acquire()` is always uncapped. Dev-mode double-release guard (throws when `__DEV__` is truthy). `release()` reads **`globalThis.__DEV__` as a property**, not the bare identifier — the identifier form costs ~270 ns per evaluation under JSC wherever the global is undeclared, and this runs once per released object (PERF-10/B28). A bundler `define` that substitutes a bare `__DEV__` will therefore not reach it; set `globalThis.__DEV__` instead. Most non-RN runtimes declare nothing at all — that undeclared state is exactly the configuration PERF-10 made cheap — so this is a thing the host has to do, not something it gets for free. The constructor keeps the identifier form on purpose (once per pool, and it is the site dead-code elimination can fold). `live` getter = currently out-of-pool count. `created` getter = cumulative factory calls from `acquire()`/`tryAcquire()` only; `prewarm()` is excluded. Intended use: snapshot before and after a frame — a non-zero delta in steady state means unexpected allocation. |

**Physics interpolation.** Read `loop.alpha` in an `onPreRender` callback to lerp between the previous and current physics positions for smooth visuals at any display refresh rate. `alpha` is 0 when the loop was not constructed with a `fixedDt` option.

### `@flare-engine/ecs`

| API                                   | Description                                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `World`                               | `spawn() → entityId`, `destroy(entityId)`, `add<T>(entityId, def, data?)`, `remove(entityId, def)`, `get<T>(entityId, def)`, `query(...defs) → Query`, `queryBuilder() → QueryBuilder`, `removeQuery(q)`, `addSystem(fn, priority?)`, `step(dt)`. Each `World` keys component storage and query matching by the `ComponentDef` object, so two definitions never share storage, whichever copy of the package made them. There is no cap on component types: a `World` registers a definition the first time it is used there, and sizes its archetype masks to the number it has registered. The mask layout is internal and not part of the contract ([ADR-0012](adr-0012-0-5-0-breaking-set.md) row 3). |
| `Query`                               | `entities: readonly number[]` — the live array of matching ids; walk it by index on hot paths (zero-alloc). `count`, `has(id)`. Also iterable: `for...of` is the convenience form — it allocates an iterator and, on Hermes, a result object per entity, so keep it off the frame path. `onEntityAdded`, `onEntityRemoved` signals. An abstract class: only a `World` creates one, through `world.query()` or `world.queryBuilder()`, and `new Query()` does not compile; a query a `World` returns is an `instanceof Query`. It has no mask members and no `matches()` — test membership with `query.has(id)`. |
| `QueryBuilder`                        | `with(...defs)`, `without(...defs)`, `build() → Query`. Obtained from `world.queryBuilder()` only — the constructor takes the world's registration hook, so `build()` returns a query the world keeps populated and a bare `new QueryBuilder()` does not compile. `build()` on a builder constructed by hand throws: only a `World` can turn definitions into a `Query`. |
| `defineComponent<T>(name, defaults?)` | Type-safe component factory. Returns `ComponentDef<T>` — `{ name, create() }` — used by `world.add/get/remove`. A definition carries no id and no bit: the object itself is the key, in a `World` and in your own `Map<ComponentDef<unknown>, …>`. Any number of definitions can exist in one process. |
| `defineSystem(query, fn)`             | Helper that binds a query to a per-frame update fn. Register with `world.addSystem(sys.worldFn)`.                                        |
| `definePrefab(name, ...[def, data?])` | Prefab factory; `prefab.spawn(world) → entityId`. Plain-object data is stored by reference and shared by every spawn; pass `() => T` for per-entity mutable state. |
| `FSM`                                 | Lightweight state machine. `onEnter`, `onExit`, `onUpdate`, transitions.                                                                 |
| `createMovementSystem(world)` | Integrates `Position` by `Velocity * dt`. Zero-alloc — indexed walk over `query.entities`, no iterator. |
| `createLifetimeSystem(world, onExpire, query?)` | Decrements `Lifetime.remaining`; calls `onExpire(id, world)` (deferred, after read loop) when `remaining <= 0`. Destroy/pool policy is caller-owned. Zero-alloc steady state — indexed walk over `query.entities`, grow-only scratch. Optional `query` (a `Query` registered via `world.query(...)`) limits which entities are scanned; defaults to `world.query(Lifetime)` when omitted. Query is resolved at construction time — zero per-frame overhead. |
| `createBoundsCullSystem(world, bounds, onCull, query?)` | Culls entities whose `Position` falls outside `CullBounds`. Reads `bounds` live each frame (mutate to follow camera). Calls `onCull(id, world)` deferred. `CullBounds = { minX, minY, maxX, maxY }`. Optional `query` limits which entities are scanned; defaults to `world.query(Position)` (all Position holders) when omitted. Supplying a narrower caller-owned query avoids scanning unrelated entities (e.g. scrolling backgrounds) and eliminates duplicate query registration cost. Query is resolved at construction time. |
| `createFollowerSystem(world)` | Pins `Position` of each `Follower` entity to `target.Position + (offsetX, offsetY)`. Silently skips if target is gone or has no `Position`. |
| `createOrphanCullSystem(world, onOrphan)` | Fires `onOrphan(id, world)` for each `Follower` whose target entity no longer exists. Deferred. Opt-in — separate from follower pin logic. |
| `CullBounds` (type) | `{ readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }`. Plain numbers; no physics dep. |

**Recommended system priority order:** `createMovementSystem` (0) → `createFollowerSystem` (1) → `createBoundsCullSystem` / `createOrphanCullSystem` (2+). Priority and registration are caller-owned via `world.addSystem(sys.worldFn, priority)`.

**Built-in components:** Position, Velocity, Rotation, Scale, Parent (from math types), Lifetime (countdown seconds), Follower (target + offsetX/offsetY).

**Performance:** Object-per-component storage in a Map per ComponentDef. Archetype bitmask on each entity for O(1) query membership. SoA Float32Array storage is **deferred** — add only if benchmarks show it matters.

---

## Layer 2: System Modules

### `@flare-engine/render`

| API             | Description                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Renderer`      | Manages Skia canvas. `setCanvas(canvas)`, `begin(clearColor?)`, `end()`, `applyCamera(...)`. `canvas` getter throws `Renderer: no canvas set` when `setCanvas()` has not run. `stats.drawCalls` = number of SpriteBatch flush runs this frame (one per maximal consecutive same-key run), NOT the number of raw canvas calls — one flush run can become 9 canvas `drawAtlas` calls (outline, frame-renderer.ts:700-710), n `drawImageRect` calls (stretch, where outline is dropped to alpha-only), or n `drawRect` calls (zone-bg effects). Equal to `stats.batchCount` whenever `SpriteBatch.flush` is the only writer (both are incremented together at its two call sites); `recordDrawCall()`/`recordBatch()` are independent public methods and can diverge them if a custom batching system drives them directly. |
| `SpriteBatch`   | Wraps Skia `<Atlas>`. `draw(image, frame, x, y, w?, h?, effect?, anchorX?, anchorY?, alpha?, rotation?, stretch?, blend?, flipX?, flipY?, color?)` queues a sprite; `drawRaw(image, sx, sy, sw, sh, dx, dy, dw, dh, effect?, anchorX?, anchorY?, alpha?, rotation?, stretch?, blend?, flipX?, flipY?, color?)` for raw source rects; `flush(drawAtlas, renderer?)` groups maximal **consecutive runs** by `(image, effect, alpha, stretch, blend, flipX, flipY)` key and invokes `drawAtlas` once per run — **z-order is preserved** (no global merge across interleaved keys). Consecutive sprites sharing all seven key fields merge into a single draw call; interleaved keys produce separate calls in insertion order. `alpha` defaults to `1`; values in `[0, 1]`. **Per-sprite colour:** the optional trailing `color` is a packed-ARGB multiplier (`0xAARRGGBB`) — each texel is multiplied by it channel by channel, so white (`0xFFFFFFFF`) changes nothing. A sprite is *coloured* when the argument is passed at all (an explicit `0xFFFFFFFF` counts); `SpriteDrawCommand` gains no field — the batch keeps the colours in a grow-only `Uint32Array` beside its commands. For a coloured sprite `alpha` (clamped to `[0, 1]`) is multiplied into the colour's alpha byte when it is queued (`round(A × alpha)`), and the run key becomes `(image, effect, stretch, blend, flipX, flipY)`: **`alpha` leaves the key**, so consecutive coloured sprites that differ only in colour or alpha are one run. Coloured-ness is itself part of the key — a coloured sprite and an uncoloured one never share a run — and uncoloured sprites keep the seven-field key, `alpha` included. The `flush` callback is `(image, commands, colors?)`: an uncoloured run calls it with two arguments as before; a coloured run adds `colors: Uint32Array`, where `colors[i]` is `commands[i]`'s colour with its alpha folded in (`commands[i].alpha` still holds the value passed to `draw`). The buffer is reused across runs and may be longer than `commands`: read its first `commands.length` entries, inside the callback only. `rotation` (radians, CW, default `0`) rotates the sprite about its anchor point via the RSXform similarity transform — uniform scale only; non-uniform scale combined with rotation, and one-axis mirrors (negative-determinant transforms, i.e. `scos² + ssin² ≥ 0` but determinant `scos·1 - ssin·0 < 0` when a single axis is negated) are not expressible via a single RSXform — this is the structural constraint; use `flipX`/`flipY` instead. `stretch` (default `false`) — opt-in non-uniform scale via `drawImageRect`; rotation unsupported in stretch mode. `blend` (`'normal'` default / `'additive'`) — additive uses Skia `BlendMode.Plus`; `PaintLike.setBlendMode?` is optional and mocks without it silently stay in SrcOver. `flipX` / `flipY` (default `false`) — mirrors the sprite about its centre via a canvas `scale(±1, ±1)` transform around each `drawImageRect` call; one draw call per flipped sprite (per-sprite cost, documented); `rotation` is honoured (rotate about the anchor, then mirror about the centre — still one `drawImageRect` per flipped sprite); `flip + outline` falls back to plain stretch paint. `setCullBounds(minX, minY, maxX, maxY)` / `clearCullBounds()` — opt-in viewport cull bounds; read by `drawNineSlice` for AABB precheck; zero-alloc in steady state. `get cullBounds(): BatchCullBounds | null`. `allocCount` getter = cumulative pool-miss allocations; should be 0 after warm-up. |
| `drawNineSlice` | `drawNineSlice(batch, image, frame, x, y, w, h, inset, effect?, alpha?)` — 9-slice (scale-9) helper. Divides the source frame into a 3×3 grid by `inset` source pixels. Corners draw at natural size; edges stretch along one axis; centre stretches in both. All nine slices use `drawImageRect` (`stretch=true`) — they form their own consecutive batch run, separate from Atlas sprites. Degenerate slices (zero source or destination area) are skipped. Reads `batch.cullBounds` for a coarse AABB precheck before drawing any slices; does NOT cull individual slices. `inset` is clamped to half the frame dimension and half the destination dimension so corners never overlap. |
| `Camera2D`      | `position`, `zoom`, `rotation`, `viewport`, `bounds`, `shake(intensity, duration)` — jitter of 30 eased (smoothstep) samples per second of the shake's elapsed time, not one value per `update` call, so its path agrees within about 8% from 60 Hz up, `shakePerlin(intensity, duration)` — Perlin/FBM-noise shake, overwrites any in-flight shakePerlin. Both `shake` and `shakePerlin` offsets are summed in `effectiveX`/`effectiveY` and respect `motionScale`. Allocating: `worldToScreen`, `screenToWorld`, `getBounds`. Zero-alloc: `worldToScreenInto(x, y, out)`, `screenToWorldInto(x, y, out)`, `getBoundsInto(out)`. `follow(target, opts?)` replaces any previous follow target; use `unfollow()` to stop. |
| `sortByDrawOrder` | In-place insertion sort by `.z`. Optional `length` param to sort only the first N entries (useful for pooled arrays). Mutates input; nearly-sorted frame-to-frame input makes it O(n). |
| BMFont text     | Functional cluster for bitmap text: `parseBMFontJSON(json)` → `BitmapFont`, `measureText(font, str)` → pixel width, `drawText(batch, font, str, x, y, opts?)` queues glyphs through `SpriteBatch`. `getKerning(font, prev, curr)`. Batches with sprites. `measureText` and `drawText` read the string by code point, so a glyph whose id is above 0xFFFF measures, draws and kerns; an unpaired surrogate is a missing glyph and is skipped. `BitmapFont.kernings` is keyed `first * 0x200000 + second` ([ADR-0012](adr-0012-0-5-0-breaking-set.md) row 12): `parseBMFontJSON` fills it and `getKerning` reads it, and a map filled or read by hand has to use the same key. |
| `RenderSystem`  | `createRenderSystem(world, query, positionDef, spriteDef, batch)` returns a per-frame fn typed `RenderSystem`: callable as `() => void`, plus `dispose()`. Queries entities with Position+Sprite, sorts by z, queues into `batch`. Keeps its draw order between frames and tracks membership through `query.onEntityAdded` / `onEntityRemoved`; `dispose()` drops those subscriptions, after which the fn queues nothing. Storage stays bounded whether or not the fn runs: removed entries are reclaimed on add as well as on each frame. Equal `z` draws in the order entities joined the query. **Does not call `batch.flush()`** — the frame owner flushes once per frame across all draw sources. |
| `SpriteEffects` | `tint(color, amount)`, `flash(color, sec)`, `grayscale(amount)`, `outline(color, width)`, `custom(shader, uniforms)`, `water(color, foamColor, waveSpeed, waveAmplitude)`, `fog(color, density?, speed?, scale?)`, `fire({ color, tipColor, speed?, intensity? })`, `dropShadow({ color, offsetX?, offsetY?, blur? })`. Effects are **immutable**; `updateEffect(effect, dt)` returns a new effect (or same reference if time-invariant) or `null` on expiry. `WaterEffect` carries `{ type:'water', color, foamColor, waveSpeed, waveAmplitude }` — time-invariant; time is passed via `beginFrame(w, h, time)`. SkSL source exported as `WATER_SKSL`. `FogEffect` carries `{ type:'fog', color, density, speed, scale }` — time-invariant; 4-octave FBM noise animates each frame. SkSL source exported as `FOG_SKSL`. `FireEffect` carries `{ type:'fire', color, tipColor, speed=1.0, intensity=0.8 }` — time-invariant; value-noise FBM flame rises upward each frame. SkSL source exported as `FIRE_SKSL`. `DropShadowEffect` carries `{ type:'drop-shadow', offsetX, offsetY, blur, color }` — time-invariant (`color.a` is the shadow opacity); applied via Skia `ImageFilter.MakeDropShadow` on a reused paint so the sprite and its offset/blurred/tinted shadow draw in one pass; requires `Skia.ImageFilter` (falls back to the unfiltered sprite when absent — CPU/test surfaces). Added to `AnySpriteEffect`. All time-varying effects are compiled lazily and cached by `@flare-engine/react` skia-bridge. **Shader effects** (`custom`, `water`, `fog`, `fire`) are drawn as a shader-filled rect over the sprite's destination, not as the sprite's image: Skia ignores a paint's shader on a colour-image draw. What that replaces, and the shader's coordinate space, are specified once, in the TSDoc of `CustomShaderEffect` (`packages/render/src/sprite-effects.ts`). When `Skia.RuntimeEffect` is absent or a built-in shader fails to compile, `water` / `fog` / `fire` draw the plain sprite. |
| Zone BG Effects | Six procedural-silhouette sprite effects for zone backgrounds. All are time-invariant (callers update `scrollOffsetY` each frame from Skia-bridge time); `updateEffect` returns the same reference. Factories: `roofsCity({ skyColor, roofColor, scrollOffsetY?, density?=6 })` — AABB hash-field rooftop skyline, SkSL `ROOFS_CITY_SKSL`; `forestCanopy({ skyColor, leafColor, scrollOffsetY?, density?=5 })` — value-noise tree line, SkSL `FOREST_CANOPY_SKSL`; `riverWave({ waterColor, foamColor, scrollOffsetY?, waveScale?=2 })` — 1D height-field wave with foam crests, SkSL `RIVER_WAVE_SKSL`; `moonCrater({ moonColor, craterColor, scrollOffsetY?, craterCount?=4 })` — polar-SDF craters, SkSL `MOON_CRATER_SKSL`; `caveInterior({ caveColor, glowColor, scrollOffsetY?, stalactiteCount?=8 })` — stalactite silhouettes hanging from top edge, SkSL `CAVE_INTERIOR_SKSL`; `mountainHills({ skyColor, hillColor, scrollOffsetY?, ridgeScale?=1.5 })` — FBM height-field ridge, SkSL `MOUNTAIN_HILLS_SKSL`. Types: `RoofsCityEffect`, `ForestCanopyEffect`, `RiverWaveEffect`, `MoonCraterEffect`, `CaveInteriorEffect`, `MountainHillsEffect`. All six added to `AnySpriteEffect` union. Bridge wiring (`applyZoneBg`) is the caller's responsibility via `custom(compiledShader, uniforms)` or a dedicated `@flare-engine/react` extension. |
| `SpriteData`    | ECS component type: `{ image, frame, z, width?, height?, effect?, anchor?, alpha?, rotation?, stretch?, blend?, flipX?, flipY? }`. `alpha` is a mutable per-instance multiplier in `[0, 1]`, default `1`. Write directly: `sprite.alpha = 0.5`. `rotation` is in radians, CW (Skia Y-down convention), default `0`; rotation is applied about the sprite's anchor point. `stretch` (default `false`) — when `true`, the sprite is drawn via `canvas.drawImageRect` so `width` and `height` are honored **independently** (non-uniform scale). Stretched sprites are NOT batched with regular sprites; rotation is unsupported in stretch mode. `blend` (`'normal'` default / `'additive'`) — additive uses Skia BlendMode.Plus. `flipX` / `flipY` (default `false`, optional) — mirrors the sprite about its centre; routes through `drawImageRect` per sprite; `rotation` is honoured (rotate about the anchor, then mirror about the centre). The render system threads all fields to `SpriteBatch.draw()` — no allocation. `Sprite` is a pre-registered `ComponentDef<SpriteData>` for drop-in use. |
| `resetXformCounters()` / `getXformCounters()` | `__DEV__`-gated diagnostic counters for the `fillXforms` transform path inside `createFrameRenderer`. The gate reads **`globalThis.__DEV__` as a property** rather than the bare identifier (PERF-10/B28 — ~270 ns per evaluation under JSC when the global is undeclared, once per sprite per transform pass); toggling `globalThis.__DEV__` at runtime works exactly as before, but a bundler `define` of a bare `__DEV__` does not reach it. `getXformCounters(): { rotated: number; unrotated: number }` returns cumulative counts of the two branches taken since last reset (allocates one object per call — not hot-path). `resetXformCounters(): void` zeros both counters unconditionally (no `__DEV__` guard — safe to call in production). When `__DEV__` is falsy or absent both counters remain 0. Use pattern: `resetXformCounters()` before a frame, `getXformCounters()` after to assert the rotated/unrotated split, and `rotated + unrotated` to assert transform work is linear in sprite count. These count transform **writes, not sprites** — `drawOutlined` passes each run through `fillXforms` 9 times (8 offset passes + 1 main pass), so an outlined run contributes 9 hits per command, matching the work the renderer actually performs. Scope: counters are **process-global** — shared by every `createFrameRenderer` instance; with more than one FrameRenderer live the readings are summed across all instances. |
| `FrameRenderer.drawAtlas(image, commands, colors?)` | `drawAtlas(image: SkImageLike, commands: SpriteDrawCommand[], colors?: Uint32Array): void` — draws one run; pass it straight to `SpriteBatch.flush`. Without `colors` the run draws as it always has: the surface gets the 4-argument `drawAtlas(image, srcRects, dstXforms, paint)` (7 with a sampling setting, 5th and 6th `undefined`) at the `alpha` of the run's first command. With `colors` — packed ARGB (`0xAARRGGBB`), `colors[i]` for `commands[i]`, only the first `commands.length` entries read — the run is drawn with **per-sprite colour under Skia's Modulate blend**: every texel of sprite `i` is multiplied by `colors[i]`, alpha included, so the colour's alpha byte is that sprite's opacity, the paint stays at alpha 1 and `commands[i].alpha` is not read. Transparent texels stay transparent. The surface call becomes `drawAtlas(image, srcRects, dstXforms, paint, 13, colors)` (plus `sampling` as the 7th argument when set): `blendMode` is always the explicit numeric `BlendMode.Modulate` (13), because left out RN Skia defaults to DstOver and CanvasKit to SrcOver; `colors` is a `Float32Array[]` of `[r, g, b, a]` (0-1, unpremultiplied), one per rect — the form RN Skia's native `drawAtlas` reads, and its length always equals `srcRects.length` (RN Skia throws otherwise). `DrawSurfaceLike.drawAtlas`'s `blendMode` / `colors` parameters are typed `number` / `Float32Array[]` accordingly (previously `undefined` placeholders). The `Float32Array(4)` colours are pooled and the arrays of them cached per run length under the same rule as the source-rect and transform slices (one array per length up to 256, one shared slot above), so a coloured frame whose run lengths have been seen before allocates nothing — a run longer than 256 whose length differs from the previous long run rebuilds its array, exactly as its rect and transform slices already do; the surface must read the colours during the call. A sprite effect combines with colours: the effect's paint (colour filter, shader, image filter) is applied to the already-multiplied sprite, and an `outline` run passes the colours to its eight silhouette passes and its main pass. **Not atlas draws:** on the stretch / flip path (`drawImageRect`) and the zone-background path (`drawRect`) there is no per-sprite colour slot — each sprite is drawn at its colour's **alpha only** (`setAlphaf` per sprite) and the colour's RGB is ignored. |
| `FrameRenderer.setImageSampling(image, sampling)` / `ImageSampling` | `setImageSampling(image: SkImageLike, sampling: ImageSampling): void`; `ImageSampling = 'nearest' \| 'linear'`. Per-image texture sampling, held in a per-renderer `WeakMap` keyed by the image (an atlas or a texture); applies to every draw of that image on both the atlas path (`drawAtlas`) and the stretch/flip path (`drawImageRect`). The last call wins. An image with no setting keeps each path's own Skia default — linear on the atlas path, nearest on the stretch path — so nothing changes until a caller opts in. Any other mode throws `RangeError`. `DrawSurfaceLike` mirrors RN Skia's signatures for this: `drawAtlas(image, srcRects, dstXforms, paint, blendMode?, colors?, sampling?)` receives the pre-created `SamplingOptionsLike` (`{ filter: number; mipmap?: number }` — 0 = Nearest, 1 = Linear) as its 7th argument only for an image with a setting, with the 5th and 6th left `undefined` for an uncoloured run (a coloured run fills them — see `FrameRenderer.drawAtlas`); an unset image makes exactly the previous 4-argument call. The optional `drawImageRectOptions(image, src, dst, filterMode, mipmapMode, paint)` takes the sampled stretch/flip draw (mipmap always 0 = None); a surface without it falls back to `drawImageRect`. One `WeakMap` lookup per `drawAtlas(image, commands)` batch run, not per sprite; the two sampling objects are module constants, so the frame loop allocates nothing. |

**Rendering modes:** Retained (Atlas) for game entities, Immediate (Picture) for particles/effects. Compose in the same Canvas.

### `@flare-engine/input`

| API               | Description                                                                       |
| ----------------- | --------------------------------------------------------------------------------- |
| `InputManager`    | `pointer` (primary touch — the finger that started the current gesture; does not transfer to a remaining finger when it lifts, stays unset until every touch is up), `touches[]` (every active touch), `keyboard` (buffered key edges), `update()` per frame. |
| `Pointer`         | `position: Vec2`, `isDown`, `justPressed`, `justReleased`, `delta: Vec2` (movement since the last frame reset; a new press does not count as movement) |
| `GestureDetector` | Signals: `onTap`, `onSwipe`, `onPinch`, `onLongPress`. `pointerUp(x, y, elapsedSinceDown?)` — `elapsedSinceDown` is optional; omit it to use the elapsed time `update(dt, ...)` already accumulated. One clock per press: a long press already fired for the current press suppresses tap/swipe. |
| `VirtualJoystick` | Data functions only: `createJoystickState`, `updateJoystick`, `releaseJoystick`. `deadZone`, `maxRadius`, `direction: Vec2`, `magnitude`. RN component lives in `@flare-engine/react`. |
| `VirtualButton`   | Data functions only: `createButtonState`, `pressButton`, `releaseButton`. `isPressed`, `justPressed`, `justReleased`. RN component lives in `@flare-engine/react`. |

Polling model + signals. Screen-space coords; use `camera.screenToWorldInto()` for world coords. Virtual controls render as RN Views overlaid on the Skia canvas. Per-frame edge flags use two deliberate shapes: per-thing boolean fields (`Pointer`/`VirtualButtonState`/`GamepadButtonState` all `justPressed`/`justReleased`) for state already held by reference, and keyed query functions (`KeyboardState.wasPressed`/`wasReleased(code)`, `wasButtonPressed`/`wasButtonReleased(state, button)`) for state addressed by an id.

### `@flare-engine/physics`

**Tier 1 — Built-in AABB (implemented):**

| API                                         | Description                                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `CollisionWorld`                            | `add(entity, shape, x, y, isTrigger?, layer?, mask?)`, `addCollider(entity, collider, x, y)` (copies the `Collider`'s `shape` / `isTrigger` / `layer` / `mask` at add time — re-add to change them; a re-add that flips `isTrigger` ends each active pair whose kind changes with its old exit signal during the call, and the next `step()` restarts it in the new kind if the shapes still overlap), `setPosition(entity, x, y)`, `remove(entity)`, `step()`, `clear()`. `getColliderBoundsInto(entity, out): Rect \| null` (zero-alloc); `getColliderBounds(entity): Rect \| null` (allocating convenience). Both return `null` when the entity is absent. |
| `Shape`                                     | `AABB(w, h)`, `CircleShape(r)`. `shapeBounds(shape, x, y)` (allocating) and `shapeBoundsInto(shape, x, y, out)` (zero-alloc). `shapeOverlap(a, ax, ay, b, bx, by)` is **strict on every pair**: exactly-touching shapes do not collide (box/circle used `<=` until 0.4.0), and it agrees with `overlapInto(...) !== null`. A zero-radius circle collides only strictly inside a box, as a zero-size box does. |
| `overlapInto(a, ax, ay, b, bx, by, out)`    | Minimum translation vector — the shortest push separating two overlapping shapes. `Overlap { x, y, depth }`: unit axis pointing from `a` toward `b`, plus penetration depth. `null` when apart, leaving `out` untouched. `overlap(...)` is the allocating twin, `createOverlap()` makes a buffer. AABB/AABB resolves along the least-penetrated axis; a circle centred inside a box exits through its nearest face; concentric circles return `(1, 0)` rather than `NaN`. Fills the gap between `shapeOverlap`'s boolean and actually resolving the collision. |
| `CollisionWorld.raycast(ox, oy, dx, dy, maxDist, mask?)` | Nearest hit against the world's colliders, walking only the broadphase cells the ray's AABB touches, filtered by each collider's `layer` bits (`mask` defaults to all). Returns a `RaycastHit` **reused between calls** — copy what you need before casting again — or `null`. The ray AABB is padded so an axis-aligned ray is not a degenerate zero-extent query. `maxDist` must be finite: the broadphase is a uniform grid, and an infinite `maxDist` derives an infinite cell range and never terminates the walk; a non-finite `maxDist` returns `null`. Pass a large finite bound (e.g. the map's diagonal) to approximate an unbounded ray. Contrast the standalone `raycast(..., targets)`, which scans a caller-supplied list and returns a fresh hit the caller may keep — one allocated hit per call that hits, none per candidate. |
| `rayVsShapeInto(ox, oy, dx, dy, maxDist, entity, shape, x, y, out)` | Zero-alloc ray-vs-shape test writing into `out`; `null` leaves it untouched. The primitive `CollisionWorld.raycast` is built on. |
| `createCollider`                            | Helper that returns a `Collider` data object: `{ shape, isTrigger, layer, mask }`. Pass it to `CollisionWorld.addCollider`.                                                           |
| Signals                                     | `onCollisionStart`, `onCollisionEnd`, `onTriggerEnter`, `onTriggerExit`. Enter/exit events allocate a fresh `CollisionPair` so listeners may retain the reference safely. |
| `raycast(ox, oy, dx, dy, maxDist, targets)` | Closest hit against `RaycastTarget[]`. Returns `RaycastHit \| null`. Scalar inputs; caller pre-filters the candidate list — no internal broadphase. |
| `RaycastTarget`                             | `{ entity, shape, x, y }`                                                                                                                    |
| `RaycastHit`                                | `{ entity, distance, point: Vec2, normal: Vec2 }`                                                                                            |
| `SpatialIndex<V>`                           | Uniform spatial-hash broadphase. `insert`, `remove`, `update`, `query(bounds, outBuf?)`. `query` result order is **unspecified** — do not rely on insertion order. |
| `SolidGrid` / `SolidTile`                   | `SolidTile` is a structural `{ row, col }` input — `TileCollider[]` from `@flare-engine/tilemap` is assignable with no tilemap import. `SolidGrid` carries `{ width, height, tileSize, solid: Uint8Array, outside }` — `solid` has `width * height` cells indexed `row * width + col`, non-zero = solid; `outside: SolidGridOutside` (`'solid' \| 'open'`) is the map-edge rule stored by `buildSolidGrid`. |
| `buildSolidGrid(width, height, tileSize, tiles, options?)` | Builds a `SolidGrid` from a `readonly SolidTile[]`. Call once per map load; reuse across frames. `options.outside: 'solid' \| 'open'` (default `'solid'`): `'solid'` makes the map edge a wall; `'open'` treats cells outside the grid as empty, for seams between adjacent region maps. |
| `isBlockedAABB(grid, x, y, halfW, halfH)`   | Returns `true` when the AABB centered at `(x, y)` with half-extents `(halfW, halfH)` overlaps a solid tile. Leaving the map blocks only when the grid was built with `outside: 'solid'` (the default); with `'open'` only the in-grid cells the box overlaps are tested, so a box fully outside the grid is never blocked. Half-open EDGE = 1e-4: a box whose max edge lands exactly on a tile boundary does NOT count as overlapping that tile. |
| `isSolidAt(grid, col, row)`                 | Whether one cell is solid (non-zero). Coordinates that name no cell — out of range, or not an integer — follow the grid's `outside` rule, like `isBlockedAABB` at the map edge: `true` on an `outside: 'solid'` grid, `false` on an `'open'` one. Zero-alloc. |
| `setSolidAt(grid, col, row, solid)`         | Marks one cell solid (`true` writes `1`) or empty (`false` writes `0`) at `row * width + col` — a door, a breakable wall. Returns `true` when written; `false`, writing nothing, when `col` / `row` is out of range or not an integer. Zero-alloc; `isBlockedAABB` and `moveAndSlideInto` see the change on their next call. |
| `moveAndSlideInto(grid, x, y, dx, dy, halfW, halfH, out)` | Axis-separated slide: attempts `dx` then `dy` independently; a blocked axis is dropped so diagonal input slides along walls. The dy-check uses the already-updated x. Zero-alloc — writes result into `out: Vec2` and returns it. |
| `MaskShape` / `MaskPose`                    | Pixel-mask collision, beside `Shape` — **not** a member of the `Shape` union, and `CollisionWorld` does not take one: keep a box collider for the broadphase and refine its pairs with the functions below. `MaskShape` is `{ x, y, w, h, words }`: the bounds of the solid region inside a sprite frame, in frame px (`x` / `y` are its offset from the frame's corner), and `words: ArrayLike<number>` (`number[]` or `Uint32Array`) — `Math.ceil(w / 32)` 32-bit words per row, top row first, bit `c & 31` of word `c >>> 5` = column `c` of the bounds, set = solid. `MaskPose` is mutable `{ x, y, cos, sin, px, py, unit }`: world position, cosine / sine of the turn (radians, clockwise with y down), the pivot in frame px (the frame point that sits on the position) and world units per px (`> 0`). A world point reaches the frame by the inverse turn. `createMaskPose()` returns an unturned pose at the origin, pivot `(0, 0)`, `unit` 1. |
| `createMaskShape(rows, x?, y?)`             | Builds a `MaskShape` from rows of text, top first: `#` is solid, any other character clear; bounds as wide as the longest row, placed at `(x, y)` (default `0, 0`); `words` is a `Uint32Array`. Allocates — call at load. A plain object of the same layout needs no constructor. |
| `isMaskSolidAt(mask, col, row, erode?)`     | Whether the pixel at integer frame coordinates `(col, row)` is solid; `false` outside the bounds. `erode: true` requires its four neighbours solid too (the mask eroded by 1 px). Zero-alloc. |
| `maskBoundsInto(mask, pose, out)`           | World bounding box of the posed bounds rectangle — for a turned mask, the axis-aligned box around the turned rectangle. Not shrunk to the solid pixels. Zero-alloc, writes `out: Rect` and returns it; `maskBounds(mask, pose)` is the allocating twin. |
| `maskOverlapsBox(mask, pose, cx, cy, hw, hh, erode?)` | Whether a world box (centre, half extents) overlaps a solid pixel; touching is not overlapping. The box is axis-aligned in the world, so against a turned mask it is tested by its bounding box in the mask's frame: exact at a multiple of a quarter turn, generous by the box's corners otherwise. `erode` tests the eroded mask. Zero-alloc. |
| `maskOverlapsSweptBox(mask, pose, x0, y0, x1, y1, hw, hh)` | `maskOverlapsBox` sampled along the segment, both ends included, at most half a px and at most the box's smaller non-zero half extent apart, so a fast box cannot skip a 1 px feature. Capped at 257 samples: a segment too long for that spacing is sampled more coarsely and can miss. Zero-alloc. |
| `maskOverlapsCircle(mask, pose, cx, cy, radius)` | Whether a world circle overlaps a solid pixel, tested as a circle against each pixel's square in the mask's frame — exact at any turn. Strict like `shapeOverlap`: touching is not overlapping; a zero radius hits only strictly inside a pixel. Zero-alloc. |
| `maskOverlapsMask(a, poseA, b, poseB)`      | Whether a solid pixel of `a` overlaps a solid pixel of `b`; each pose turned and scaled independently. Pixels are compared as (turned) squares by separating axes, not by bounding boxes: exact up to floating-point rounding. Touching is not overlapping; for masks at different turns a contact within rounding of touching can read either way. Walks the solid pixels of the smaller mask that lie under the other's world bounds, so cost grows with the pixels of both inside that overlap. Zero-alloc. |
| `rayVsMask(mask, pose, ox, oy, dx, dy, len)` | Distance along a world ray (unit direction) to the first solid pixel it enters, at most `len`; `0` when it starts inside one; `-1` when it meets none. A grid walk in the mask's frame, exact at any turn. Returns a distance only — unlike `rayVsShapeInto` there is no hit record, point or normal, and a start inside reads `0`, not the exit. Zero-alloc. |
| `maskStripStop(mask, pose, x0, y0, x1, y1, dirX, dirY)` | Where a beam filling the world rect and travelling along one axis (`(0, -1)`, `(0, 1)`, `(1, 0)` or `(-1, 0)`) first meets the mask: the near edge of the nearest solid pixel overlapping the rect, as a world coordinate on the beam's axis; `NaN` when none does. A turned pixel counts by its bounding box. Visits every pixel of the mask. Zero-alloc. |

**Rigid bodies** live in `@flare-engine/dynamics` (next section). There is no planck.js integration, and none is planned; see the decision in [dependencies.md](dependencies.md#physics-options-evaluated).

### `@flare-engine/dynamics`

2D rigid bodies over oriented boxes (OBBs). `@flare-engine/physics` answers *did these overlap*;
`@flare-engine/dynamics` answers *where do they end up* — the two packages do not depend on each
other. Full rationale, the zero-alloc pooling design, and the resting-velocity limitation are in the
package [README](https://github.com/grzott/flare-engine/tree/main/packages/dynamics#readme); one
source per fact, so this section states the surface, not the reasoning.

| API                        | Description                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `createWorld(opts?)`        | `opts: { gravity?: Vec2; iterations?: number; sleep?: SleepOptions }`. Returns a `World { bodies, gravity, iterations }`. Sleeping is off when `sleep` is absent. Throws `RangeError` for a `sleep` threshold that is negative or non-finite, or a `sleep.steps` that is not an integer ≥ 1. |
| `addBody(world, body)`      | Pushes a `Body` onto `world.bodies`. Returns the same `body`.                                       |
| `createBody(opts)`          | `opts: { position, half, density?, velocity?, angle?, angularVelocity?, restitution?, friction?, static? }`. Derives mass/inertia from `half` × `density`; `static: true` yields `invMass = invInertia = 0`. |
| `step(world, dt)`           | Advances the world by `dt` seconds: integrate velocities → broadphase (AABB) + narrowphase (SAT + face clip) → sequential-impulse solve (Coulomb friction, restitution, Baumgarte bias) → integrate positions. No-op for `dt <= 0`. Zero-alloc in steady state — all per-step scratch is pooled per `World`. With `sleep` set: a dynamic body under both thresholds for `steps` consecutive steps has its velocities zeroed and is skipped by integration and by pair tests against other sleeping or static bodies; it wakes when touched by an awake body that moved on the previous step, when its `velocity`, `angularVelocity`, `position` or `angle` is written, or via `wakeBody`. No islands: a woken stack wakes one level per step. A world not created by `createWorld` is adopted on first `step` with sleeping off. |
| `isSleeping(world, body)`   | `true` when `body` is asleep in `world`; `false` with sleeping off, for a world not created by `createWorld`, for a body not in `world.bodies`, or before the first `step` since it was added. O(n) (`indexOf`). |
| `isAtRest(world)`           | `true` when every dynamic body in `world.bodies` is asleep — vacuously true with no dynamic bodies, `false` with sleeping off and at least one. The `done` rule for a `stepUntil` bake. |
| `wakeBody(world, body)`     | Clears the sleep state of an asleep `body` (its velocities stay 0) so the next `step` integrates it again; no-op otherwise, including with sleeping off or for a body not in `world.bodies`. For a sleeper whose support was removed from `world.bodies` or moved. |
| `stepUntil(world, dt, opts)` / `stepUntilInto(world, dt, opts, out)` | `opts: { budgetMs: number; maxSteps?: number; done?: () => boolean; now?: () => number }`. Repeats `step(world, dt)` and, after each step, checks in order: `done()` true → stops with `complete: true`; `steps >= maxSteps` → `complete: false`; `now() - start >= budgetMs` → `complete: false`. Always takes at least one step. `now` defaults to `performance.now`, falling back to `Date.now`; inject it for deterministic tests. Returns a `StepUntilResult { steps, complete }`; the `…Into` form writes `out` and returns it, zero-alloc. Throws `RangeError` for a non-finite or non-positive `dt`, a negative or non-finite `budgetMs`, or a `maxSteps` that is not an integer ≥ 1. |
| `createTimeline(elementCount, dt, opts?)` | `opts: { stride?: number; maxFrames?: number }` (defaults 3 and 900). Returns a `Timeline` backed by one `Float32Array` of `elementCount * stride * maxFrames` allocated up front. `record(writer, until?)` writes frames until `until()` returns `true` or the buffer is full; without `until`, exactly one frame; element `i` of a frame lives at `frameBase + i * stride`. `sampleInto(progress, out)` clamps `progress` to `[0, 1]` (`NaN` reads as 0) and lerps the two bracketing frames into `out` (length ≥ `elementCount * stride`), zero-alloc; zeros before the first frame. Values are stored as written — angles are never wrapped. Throws `RangeError` for a non-integer or negative `elementCount`, a non-finite or non-positive `dt`, or a `stride` / `maxFrames` below 1. |
| `Body`                      | `{ position: Vec2; velocity: Vec2; angle: number; angularVelocity: number; half: Vec2; invMass: number; invInertia: number; restitution: number; friction: number }`. `position` / `velocity` are mutable plain objects written in place every `step()`, not getters. `angle` accumulates `ω·dt` and is **never** wrapped to `[-π, π]`, so a consumer may lerp between recorded angles across multi-turn spins. |
| `isStatic(body)`            | `true` when `invMass === 0`. The supported way to test staticness — `static` is a `createBody` input, not a `Body` field.                            |
| `BodyOptions`               | The `createBody` input type, exported so consumers can name it.                                     |
| `WorldOptions`              | The `createWorld` input type, exported so consumers can name it.                                    |
| `SleepOptions`              | `{ linearThreshold: number; angularThreshold: number; steps: number }` — `WorldOptions.sleep`. Speeds in px/s and rad/s (same units as `Body.velocity` / `Body.angularVelocity`); `steps` is the consecutive under-threshold step count before a body sleeps. |
| `StepUntilOptions`          | The `stepUntil` / `stepUntilInto` options type, exported so consumers can name it.                 |
| `StepUntilResult`           | `{ steps: number; complete: boolean }` — the `stepUntil` return type and the `stepUntilInto` `out` shape. |
| `Timeline`                  | `{ readonly elementCount; readonly frameCount; readonly duration; record(writer, until?); sampleInto(progress, out) }`. `duration` is `(frameCount - 1) * dt`, 0 below two frames. |
| `TimelineOptions`           | The `createTimeline` options type, exported so consumers can name it.                               |
| `TimelineWriter`            | `(buf: Float32Array, frameBase: number) => void` — the `record` callback type.                      |

```ts
import { addBody, createBody, createWorld, step } from '@flare-engine/dynamics';

const world = createWorld({ gravity: { x: 0, y: 1800 } });
const box = addBody(world, createBody({ position: { x: 0, y: 0 }, half: { x: 10, y: 10 } }));
step(world, 1 / 60);
```

**Out of scope in v1:** joints, sleep islands, resting-velocity damping, CCD (continuous collision
detection), circle/polygon shapes, ECS coupling, and any broadphase beyond the brute-force all-pairs
AABB pass.

### `@flare-engine/audio`

| API            | Description                                                                                |
| -------------- | ------------------------------------------------------------------------------------------ |
| `AudioManager` | `init()`, `suspend()`, `resume()`. Manages AudioContext.                                   |
| `SFXPool`      | Pre-decoded buffers. `play(name, { volume?, rate?, loop?, delay?, offset? })`. `rate` applies only when the injected node exposes a `playbackRate` param. `delay` (seconds) schedules the start on the context clock. `offset` (seconds) starts that far into the buffer. Polyphony management (max N, oldest killed). `play` returns an `SFXHandle`: `stop()`, `setRate(value, rampSeconds?)`, `setVolume(value, rampSeconds?)`. |
| `Music`        | `play(name, loop = true, offset?)`, `stop`, `crossfadeTo`, `setRate(value, rampSeconds?)`, `setVolume(value, rampSeconds?)`, `get position(): number`. One track at a time, loops by default. `offset` (seconds) starts the track that far into its buffer; `position` is how far into its buffer the current track has played. `stop` stops the current track and any track still fading out from a crossfade; `play` does the same before starting its track. `crossfadeTo` during a running fade stops the older fading-out track at once and fades out the current one. |
| `createChannels(ctx)` | Factory returning a `Channel` map keyed by `ChannelName` (`master`, `sfx`, `music`). Gains 0.0–1.0. In-memory only — MMKV persistence is deferred. |
| `renderSynth(sound, sampleRate, out)` | Renders a `SynthSound` (`wave`: sine / square / saw / noise, `frequency` → optional `endFrequency` linear sweep, `duration`, ADSR `envelope?`, `volume?`, noise `seed?`) as mono PCM into the caller's `Float32Array`; returns samples written, allocates nothing. `synthSampleCount(duration, sampleRate)` sizes the array; `fillPCMBuffer(buffer, pcm)` copies it into every channel of a `PCMBufferLike`. |
| `decodeSounds(ctx, sources)` | Decodes named sound files into buffers of the same names for `SFXPool.register` and `Music.register`. `ctx` is a `DecodingContext`, an `AudioContextLike` that has `decodeAudioData`; `canDecode(ctx)` is the type guard, and `canDecode<number \| string>(ctx)` also names the inputs a `react-native-audio-api` decoder takes besides an `ArrayBuffer` (a bundled asset's module id, a path or URL); it checks that the decoder exists, not what it takes. `sources` is a record of `SoundSource<Input>` (`Input \| ArrayBuffer`, or a promise of either; `Input` defaults to `ArrayBuffer`), all decoded at the same time. Resolves to `DecodedSounds`: `{ buffers: Map<name, AudioBufferLike>, failures: Map<name, unknown> }`, both in source order. It never rejects: a source whose promise rejects, or for which the decoder rejects or throws, is in `failures` with the reason and absent from `buffers`. |
| `playChain(pool, chain, startDuration = 0, opts?)` | Plays `chain.start` once and `chain.loop` looping; `start` and `stop` are optional, and without a start the loop begins at once. With one, the loop is scheduled `startDuration` seconds ahead on the context clock through the `delay` of `SFXPool.play`, so it begins as the start ends. `startDuration` is the `duration` of the start sound's buffer. `opts.volume` applies to every sound of the chain. Returns a `ChainHandle`, or `null` with nothing left playing when the start or the loop cannot be played. `release()` stops the start and the loop and plays `chain.stop` once; a second `release()` does nothing. |
| `resumeOnFirstGesture(ctx, target)` | For the web: resumes a suspended context on the first `pointerdown`, `pointerup`, `touchend`, `keydown` or `click` on `target`, a `GestureTargetLike` (`addEventListener` / `removeEventListener`, as `document` has). Removes its listeners once the context is running; a gesture that leaves it suspended, or whose `resume()` rejects, keeps them. Returns the teardown. On a context that is not suspended it adds no listener and the teardown does nothing. The package refers to no DOM global. |

`AudioContextLike.createBuffer?` is optional so hand-written contexts keep type-checking; it returns a `PCMBufferLike`, which adds `copyToChannel` to `AudioBufferLike`. `AudioContextLike.decodeAudioData?(data: ArrayBuffer): PromiseLike<AudioBufferLike>` is optional for the same reason.

`setRate` and `setVolume` change a playing sound: an `SFXHandle` changes its own voice, and `Music` changes its current track. With `rampSeconds` omitted the value is assigned at once. A finite, positive `rampSeconds` ramps linearly from the present value over that many seconds on the context clock (`setValueAtTime` at `currentTime`, then `linearRampToValueAtTime`); any other value assigns at once. `setVolume` sets the per-voice gain that the `volume` option sets (for `Music`, the track's own gain, which `play` starts at 1 and `crossfadeTo` fades in to 1), so the output node's gain still multiplies it. `setRate` sets `AudioBufferSourceNodeLike.playbackRate` and is a no-op when the node has none; when that param has only a `value`, every change is assigned at once. Both are no-ops once the voice has stopped, been evicted or ended, and on `Music` when no track is current. Rate and volume belong to the track: the next `Music.play` or `crossfadeTo` starts its track at volume 1 and the node's own rate. A later call ends a ramp that is still running and starts from the value it has reached; that includes a crossfade's fade-in, and `crossfadeTo` does the same to a ramp on the outgoing track. It does so through the optional `AudioParamLike.cancelAndHoldAtTime`, or `cancelScheduledValues` when that is missing or throws; on a param with neither, the earlier ramp can override the later call. A `setRate` made before an asynchronously created source resolves is kept and assigned, without a ramp, when the source starts.

A start offset (`PlaySFXOptions.offset`, the `offset` of `Music.play`) is in seconds into the buffer and reaches the node as `AudioBufferSourceNodeLike.start(when, offset)`, with a `when` of 0 when there is no `delay`. With no offset, or one that is `NaN`, zero or negative, `start` is called as before, without an offset argument. An offset past the buffer's end is clamped to `AudioBufferLike.duration`, looping or not: a sound or track that does not loop then ends at once, and a looping one starts from the beginning. A `duration` that is not a finite number sets no upper bound. `Music.position` is the seconds into its buffer that the current track has reached, and 0 when no track is current, which includes after `stop` and after a track that does not loop has ended; to resume a track, read `playing` and `position` before `stop` and pass them to `play`. It is computed from `AudioContextLike.currentTime`, the start offset and the rates set through `Music.setRate` (ramps included), not read from the node, so it stands still while the context is suspended. A looping track's position wraps at `duration`; one that does not loop stays at `duration` until it ends. After `crossfadeTo`, which starts its track at the beginning, it is the position of the track fading in. Before an asynchronously created source resolves it is the start offset, and it counts from the moment the source starts.

`AudioContextLike.createBufferSource()` returns `AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>` ([ADR-0012](adr-0012-0-5-0-breaking-set.md)): a node at once, or a thenable that resolves to one (the `react-native-audio-api` web context). Code that calls `createBufferSource()` itself must await or narrow the result. `SFXPool` and `Music` use a node at once. Given a thenable they claim the voice at once (`SFXPool.play` returns its handle and the voice counts toward polyphony; `Music.playing` reports the track) and start the source when it resolves. A source that resolves after its voice was stopped, evicted or replaced is never connected or started, and a rejected thenable frees the voice. A `delay` and a crossfade's ramps are timed from the call, not from the moment the source resolves.

Lifecycle is manual — the package wires no automatic listener. Call `AudioManager.suspend()`/`resume()` from your own `AppState` (native) or `visibilitychange` (web) handler.

### `@flare-engine/assets`

| API            | Description                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------- |
| `AssetManager` | `load(manifest)` → Promise (fail-fast — one failure rejects). `loadManifestSettled(manifest)` → `{ loaded: string[]; failed: { key, error }[] }` (caches successes, never rejects). `get(key)`. `progress` (0-1), `onProgress` signal. |
| `AssetLoader`  | Function type `(entry) => Promise<unknown>`. Injected by the host. Two defaults ship (below); or supply your own. |
| `createFetchAssetLoader({ decodeImage, fetch? })` | Web `AssetLoader` over `fetch` (defaults to global). Per `entry.type`: `texture` → `Texture` (via `decodeImage`), `binary` → `Uint8Array`, `json`/`spritesheet` → parsed JSON. `decodeImage: (bytes) => SkImageLike \| null` — wire to `kit.MakeImageFromEncoded`. `fetch` is the structural `FetchLike`, not DOM-typed. |
| `createFileAssetLoader({ readFile, decodeImage })` | Native `AssetLoader` over an injected `readFile: (path) => Promise<Uint8Array>` (e.g. expo-file-system) — no RN import. Same per-`type` mapping; JSON is parsed from UTF-8 bytes. |
| `Texture`      | Wraps Skia SkImage                                                                           |
| `SpriteSheet`  | Parsed from TexturePacker JSON (hash + array) / Aseprite JSON. **Rotated frames are unsupported** — TexturePacker `rotated: true` frames render sideways; the parser emits a dev-mode `console.warn` naming the frame. Re-export with rotation disabled. Full support is post-launch. |
| `SpriteFrame`  | `{ name, x, y, w, h }` — one frame in an atlas.                                              |
| `createProceduralAtlas(Skia, frames, opts?)` | Builds an `SkImage` + `SpriteSheet` from `{ name, w, h, color }[]`. Row-packs by `maxWidth`, honors `padding`. Narrow `SkiaAtlasModuleLike` is injected by the caller so `@flare-engine/assets` stays runtime-agnostic. |
| `packAtlasRows(sizes, maxWidth, padding)` | The row packer `createProceduralAtlas` uses, exported for other atlas builders (`@flare-engine/shapes`' `bakeShapeAtlas`). `sizes` is `readonly { w, h }[]`; returns an `AtlasRowLayout` `{ rects: AtlasRowPosition[], width, height }` with one `{ x, y }` per input, in input order. Packs left to right and wraps when the next frame would cross `maxWidth`; `padding` is the gap between neighbours and between rows, none at the edges. A frame wider than `maxWidth` gets its own row and widens the atlas. No frames give a 1×1 layout. Pure layout — no Skia. |
| `SkImageLike`                               | Structural interface: `width(): number; height(): number; readPixels(srcX?: number, srcY?: number, imageInfo?: SkImageInfoLike): Float32Array \| Uint8Array \| null`, plus an optional `makeNonTextureImage(): SkImageLike`. Both a CanvasKit `Image` and a react-native-skia `SkImage` are assignable with no cast. `readPixels` is declared for that assignability and its arguments are **not portable**: react-native-skia accepts a call with no arguments, CanvasKit requires all three with its own `colorType` / `alphaType` enum values and a `colorSpace`. No engine package calls it; for pixel read-back, call it on the backend's own image type. |
| `SkImageInfoLike`                           | Structural image info for `SkImageLike.readPixels`: `{ width: number; height: number; colorType: unknown; alphaType: unknown; colorSpace?: unknown }`. The enum and colour-space values are backend-specific, hence `unknown`; both backends' `ImageInfo` are assignable to it. |
| `decodeImage(Skia, bytes)` | Decodes a `Uint8Array` of raw image bytes into an `SkImageLike` via `Skia.Data.fromBytes` + `Skia.Image.MakeImageFromEncoded`. Returns `null` on failure, never throws. Narrow `SkiaImageDecodeModuleLike` is injected so the package stays runtime-agnostic. |

Audio buffer types are defined in `@flare-engine/audio` (`AudioBufferLike`), not here.

---

## Layer 3: Feature Modules

### `@flare-engine/scene`

| API             | Description                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `SceneManager`  | `register(name, factory: SceneFactory)`, `go(name, data?)`, `push(name, data?, options?: ScenePushOptions)`, `pop(options?: ScenePopOptions)`. Push `options.overlay: true` keeps the scene below live (updated and drawn first, no `onExit` on push / no `onEnter` on pop; nested overlays draw bottom-up). Pop `options.keep: true` gives the popped scene `onExit` only and keeps it initialized, so its next `push` goes straight to `onEnter`; a later `go()` or `destroy()` still destroys it. Pop `options.data` is forwarded to the revealed scene's `onEnter` (dropped for an overlay pop). Default `pop()` unchanged: `onExit` + `onDestroy`. A `go()` issued while an animated `go()` is still fading out supersedes it — the superseded target gets `onDestroy` (no `onInit` / `onEnter`) and is dropped from the cache; `destroy()` does the same to a pending target; an instant `go()` also ends any transition in progress, a pending fade-out or a running fade-in. `push()` and `pop()` issued while an animated `go()` is still fading out are ignored (no lifecycle calls, no stack change; one dev warning per manager when `__DEV__` is set), because that `go()` clears the stack when the fade-out ends; they work again once the target has entered, fade-in included. A rejected `onPreload` has three outcomes. Instant `go()` (no transition, or no current scene): the call rejects with that error; the old stack is already torn down, so no scene is current; the target gets `onDestroy` (no `onInit` / `onEnter`) and is dropped from the cache, so a retry builds a fresh instance and runs `onPreload` → `onInit` → `onEnter`. `push()`: the call rejects with that error and the stack is unchanged; the pushed scene gets `onDestroy` and is dropped the same way, then the scene below gets `onEnter()` with no data to balance its `onExit` (an overlay push gave it no `onExit`, so it gets no call). Animated `go()`: the call has already resolved, so nothing rejects; the error is logged with `console.error` when `__DEV__` is set and the target still gets `onInit` → `onEnter` once the fade-out ends. |
| `SceneFactory`  | `(world: World, camera: Camera2D) => Scene`. `SceneManager` calls it with the `World`/`Camera2D` it created for this scene instance, so a factory can pre-populate the world before returning it as part of `Scene`. A zero-argument `() => Scene` factory (ignoring both parameters) is still assignable. |
| `Scene`         | Interface, not a class. `world: World` and `camera: Camera2D` are required — return the ones the factory received (or your own). Optional hooks: `onPreload`, `onInit`, `onEnter`, `onUpdate`, `onDraw`, `onExit`, `onDestroy`. `onDestroy` can follow `onPreload` without `onInit` (a `go()` target superseded during a fade-out or pending at `destroy()`, or an instant `go()` / `push()` target whose `onPreload` rejected). |
| Transitions     | Factory functions: `noneTransition()`, `fadeTransition(duration?, easing?)`, `slideTransition(duration?, direction?, easing?)`. Each returns a `Transition` with a `kind: 'none' \| 'fade' \| 'slide'` discriminator so renderers apply the right visual effect (alpha vs. translate). The optional `easing?: EasingFn` parameter (imported from `@flare-engine/math`) maps raw linear progress to an eased value; defaults to identity (linear). `state.progress` always holds the eased value. |

### `@flare-engine/animation`

| API                                    | Description                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `createSpriteAnimator(sheet)`          | Returns animator state. `playAnimation(state, name)`, `updateAnimator(state, dt)` → `SpriteFrame \| null`, `pauseAnimation(state)` / `resumeAnimation(state)` / `stopAnimation(state)`, `getCurrentFrame(state)` → `SpriteFrame \| null`. Tick-based. |
| `tween(from, to, duration, easing?)`   | Returns `Tween` state object. `updateTween(tween, dt)` → value. Chain via `chainTween`, which only sets `tween.next`: the chain is followed by `TweenManager` / `updateTweens`, never by `updateTween`. |
| `spring(value, target, config?)`       | `config` is `Partial<SpringConfig>` — `{stiffness (100), damping (10), mass (1)}` (no `target` in config; it is the positional arg). Throws `RangeError` naming the field when `mass <= 0`, `stiffness < 0`, `damping < 0` or any of them is not finite; later edits to `s.config` are not re-checked. Returns `Spring { value, velocity, target, config, atRest }`. `updateSpring(s, dt)` → value; it uses the exact damped-oscillator solution, so it is stable for any `dt` and n steps of `dt` equal one step of n·`dt`. `setSpringTarget(s, target)` wakes it; `resetSpring(s, value)` zeroes velocity. |
| `TweenManager`                         | `addTween(mgr, tween)`, `updateTweens(mgr, dt)`. Auto-removes completed.                        |
| `periodicTween(from, to, period, easing?)` | Oscillating driver that ping-pongs between `from` and `to` indefinitely. Default easing: `easeInOutSine`. Returns `PeriodicTween` state. `updatePeriodicTween(tw, dt)` → current value (wraps elapsed modulo period). `resetPeriodicTween(tw)` zeroes elapsed and restores `value = from`. Period must be > 0. |
| `createStepSequence(steps)` | Returns `StepSequence { steps, current, elapsed }`. `steps` is `StepSequenceStep[] = { duration: number }[]`; throws if empty or any `duration <= 0`. `current=0, elapsed=0`. |
| `tickStepSequence(seq, dt)` | Advances `seq.elapsed` by `dt`; drains across steps cyclically with a `while` loop (handles large dt spanning multiple steps); mutates in place (zero-alloc). Returns the new `current` index. Exactly-equal boundary (`elapsed == duration`) advances to the next step. |
| `resetStepSequence(seq)` | Sets `seq.current = 0` and `seq.elapsed = 0`. |
| `createTimedModifier<T>(value, duration, combine)` | Returns `TimedModifier<T> { value, combine, remaining }`. Throws if `duration <= 0`. |
| `tickModifier<T>(mod, dt)` | `mod.remaining -= dt`, clamped to 0. Zero-alloc. |
| `isModifierActive<T>(mod)` | `mod.remaining > 0`. |
| `applyModifier<T>(base, mod)` | Returns `combine(base, mod.value)` when active; `base` when expired (identity). Zero-alloc when `T` is `number` and `combine` is pure arithmetic. |

Animation APIs are functional (state object + free functions), not class-based — consistent with ECS/render style and tree-shakeable.

### `@flare-engine/particles`

| API               | Description                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ParticleEmitter` | `new ParticleEmitter(config, opts?)` — `EmitterOptions`: `maxParticles?` (hard cap, overrides `config.maxParticles`; default 256), `seed?` (LCG seed; default 1). Config: rate, lifetime, speed, direction, spread, gravity, start/end color/size/alpha. `reseed(seed)` restarts the deterministic random sequence. `maxParticles` is the enforced pool cap — `burst()` and `update()` stop spawning at cap, zero allocation past cap. |
| `ParticlePool`    | Pre-allocated. No GC during gameplay. `acquire()`, `tryAcquire(): Particle \| null` (returns null at cap), `update(dt, gx, gy)`, `getSize(p)`, `getAlpha(p)`, `getColor(p)` (shared buffer), `getColorInto(p, out)` (caller buffer). `created` getter = cumulative factory calls from the internal pool's `acquire()`/`tryAcquire()` only; `prewarm()` is excluded. Snapshot before and after a frame — a non-zero delta in steady state means unexpected allocation. |

| `EmitterShape` | Tagged union for `config.shape` — `{ kind: 'point' }` (default) · `{ kind: 'circle', radius, radial? }` · `{ kind: 'ring', radius, thickness?, radial? }` · `{ kind: 'rect', width, height }` · `{ kind: 'cone', radius, angle, radial? }`. Samples spawn **position** only; `direction`/`spread` continue to govern velocity. `radial: true` hands velocity to the shape's outward normal instead (`rect` has none). |
| `sampleEmitterShape(shape, rand, out, direction?)` | Writes a spawn offset + outward normal into a caller-owned `ShapeSample` (`createShapeSample()`); allocates nothing, safe per-particle. `rand` returns `[0, 1)`. `direction` orients `cone` and is ignored otherwise. `hasRadialNormal(shape)` reports whether the normal is usable. |
| `drawParticles(pool, batch, image, frame, options?)` | Queues every live particle into a caller-owned batch via `drawRaw` — zero-alloc, skipping particles whose interpolated size or alpha reached 0. `ParticleBatchLike` and `ParticleFrameLike` are **structural**, so this package takes no dependency on `render` or `assets`; a real `SpriteBatch` satisfies the former, a `SpriteFrame` the latter. `options`: `effect?` (constant for the whole call), `anchorX?`/`anchorY?` (default 0.5 — centred), `color?` (default `true`). Size, alpha, colour and rotation come from the pool's interpolators. The interpolated colour is passed per particle as `drawRaw`'s trailing `color` argument — an opaque packed ARGB (`0xFFRRGGBB`, each channel clamped to `[0, 1]` and rounded to a byte) — with `alpha` still the separate `alpha` argument and `stretch` / `blend` / `flipX` / `flipY` left `undefined` (the batch's defaults). With `color: false` the call is the 14-argument one that was the default before 0.5.0: `drawRaw(image, src…, dst…, effect, anchorX, anchorY, alpha, rotation)`, colour not applied. `ParticleBatchLike.drawRaw` declares those trailing parameters (`blend?`, `flipX?`, `flipY?`, `color?`) as optional; a structural batch that declares fewer simply does not receive the colour. |

Uses immediate mode (PictureRecorder) at the draw layer — this package owns particle data and lifecycle, not rendering. Target: 200-500 particles at 60fps.

**Implementation notes:**

- `circle` and `cone` are uniform **by area** (`sqrt`-weighted radius); without that particles bunch toward the centre. `ring` is uniform across its band instead, because area-weighting a thin band buys nothing.
- Every shape draws a **fixed** number of values from `rand` (`point` 0, all others 2), and shape sampling runs before the velocity draws. That ordering is what makes a seeded emitter replay exactly — a draw count that varied with output would shift the velocity sequence. `point` drawing zero is also why an emitter with no `shape` reproduces the pre-shape sequence bit for bit.
- Degenerate and negative extents are clamped to 0, so a mis-sized shape collapses to the origin rather than emitting `NaN` positions.
- `drawParticles` applies **alpha** and **colour** per particle — both as plain numbers, so neither costs an object. The colour is a multiplier on the frame's texels (a white frame takes it exactly; a particle left at the default white draws unchanged), so an emitter with a non-white `startColor` or `endColor` draws tinted. With a `@flare-engine/render` `SpriteBatch` every particle is a coloured sprite, so one `drawParticles` call is one run per image whatever the particles' colours and alphas, separate from uncoloured sprites queued next to it. A coloured run carries each sprite's alpha in its colour, so a `flush` callback or `DrawSurfaceLike` has to read the colours to draw it correctly. `color: false` restores the colourless draw that was the default before 0.5.0 (ADR-0012): colour is not applied and each distinct alpha is its own run. `options.effect` is still a single reference for the whole call — a batch retains the effect *reference* until flush, so it cannot vary per particle — and is for what a multiplier cannot express (flash, outline, grayscale).

### `@flare-engine/tilemap`

| API               | Description                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `parseTiled(json)`     | → `TilemapData`. Orthogonal maps, tile/object layers, properties, collision shapes, per-tile animations (`TilesetRef.animations?: Map<localId, TileAnimation>` — `frames: Uint32Array`, cumulative `ends: Float64Array` in seconds, `duration`; set only when a tile is animated; a frame `tileid` outside `[0, tilecount)` or a negative/non-finite `duration` throws `TilemapParseError`; empty or zero-length animations are dropped). |
| `parseLDtk(json)`      | → `TilemapData`. Levels, tile/entity layers, enums.                                                   |
| `parseLDtkEntities(map)` | → `LDtkEntity[]`. Flattens all object layers into spawn-ready `{ id, x, y, width, height, fields }` — `id` is the LDtk entity identifier (its type). Feed each to `world.spawn`. |
| `TilemapRenderer`      | Owns its own `SpriteBatch`. `draw(camera, flush)` culls, queues tiles into `this.batch`, then calls `flush(this.batch)` — delegates to `drawInto`. `drawInto(camera, batch, opts?)` queues visible tiles into the caller-owned `batch` without flushing — zero-alloc, enables single-flush z-ordering (tiles under sprites). Each tile's `alpha` is `layer.opacity * opts.alphaScale` (scale default 1); `opts.effect` (`AnySpriteEffect`) is set on every tile command so one shared instance keeps tiles and sprites in one batch run. `opts.time` (seconds) advances Tiled tile animations parsed onto `TilesetRef.animations`: an animated tile sources the frame at `time mod duration` (a boundary belongs to the next frame, negative time wraps forward) while its flip bits still come from the authored gid; without `time` (or non-finite) the authored tile draws. Colliders and `getTileAt` are untouched by animation. `draw` threads the same `opts`. |
| `extractColliders(data)` | → `TileCollider[]`. Extracts solid tiles → collision shapes for physics.                             |
| `getTileAt(layer, col, row)` | → the raw GID (Tiled flip bits included) at a grid position of a `TileLayer`; `0` when out of bounds. |
| `setTileAt(layer, col, row, gid)` | Writes a raw GID into one cell of `TileLayer.tiles` (`row * width + col`). Returns `true` when written; `false`, writing nothing, when the position is out of bounds or not an integer. Zero-alloc. Nothing caches tile data, so `getTileAt` and `TilemapRenderer` read the new GID on their next call; colliders already extracted and a `SolidGrid` built from them do not change — flip those with `setSolidAt` from `@flare-engine/physics`. |

#### Authoring pipeline

**Tiled (primary).** Export with Tile Layer Format = **CSV** (base64, compressed, and chunked formats throw `TilemapParseError`). Tilesets must be **embedded** (Tiled ▸ Map ▸ "Embed tilesets") OR left external and run through `flare tiled-to-flare`, which emits Tiled-shaped JSON `parseTiled` accepts directly (embeds by default; `--no-embed-tilesets` keeps the `source` ref instead, which `parseTiled` still rejects — that mode is for pipelines that resolve tilesets themselves). Only **orthogonal** orientation; only **tilelayer** + **objectgroup** layers (flatten groups, remove image layers). Each unsupported input throws `TilemapParseError` with an actionable message — thrown cases: infinite maps, non-orthogonal orientation, external tilesets, base64/compressed/chunked layer data, unsupported layer types.

**LDtk (secondary) — support matrix:**

| LDtk layer type | Output |
| --- | --- |
| `Tiles` / `AutoLayer` | Tile layer — resolved through each layer's tileset, deterministic firstGids (sorted by uid ascending). |
| `IntGrid` | Tile layer with a synthetic collision tileset — `solidTiles` populated via the `intGridSolid` predicate (default `v > 0`); non-empty layers produce colliders via `extractColliders`. |
| `Entities` | Object layer — extracted as spawn-ready `LDtkEntity[]` via `parseLDtkEntities`. |

`externalLevels: true` ("Save levels to separate files") throws `TilemapParseError`.

**Entity → ECS spawn wiring** (illustrative fragment — `world`, `Position`, `PlayerTag` are the consumer's own; tagged `no-check`):

```ts no-check
for (const e of parseLDtkEntities(map)) {
  const entity = world.spawn();
  world.add(entity, Position, { x: e.x, y: e.y });
  if (e.id === 'Player') world.add(entity, PlayerTag);
}
```

### `@flare-engine/pathfinding`

Grid pathfinding (A\*), Jump-Point Search optimization for uniform-cost grids, and a navmesh fallback for non-grid maps. No external deps beyond `@flare-engine/math`.

| API | Description |
| --- | --- |
| `Grid` / `GridConfig` / `createGrid(config)` | Walkability + cost grid. `inBounds(grid, x, y)`, `isWalkable(grid, x, y)`, `getCost(grid, x, y)`, `setWalkable(grid, x, y, v)`, `setCost(grid, x, y, n)`. |
| `findPath(grid, startX, startY, endX, endY, options?)` | A\* over `Grid`. Returns `PathResult { path, cost, explored }` or `null` when no route exists. `PathOptions` selects `manhattanDistance` / `octileDistance` / `chebyshevDistance` / `euclideanDistance` heuristics + diagonal toggle. |
| `findPathJPS(grid, startX, startY, endX, endY, options?)` | Jump-Point Search variant — explores far fewer nodes than A\*; measured on 256×256 maps (2026-11-24, #507) it searched 2.3× faster than A\* with rooms and corridors and 1.3–1.4× faster with 10–20% scattered walls, but slower on a fully open map, where A\* already walks straight; when any tile costs more than 1 (one linear scan of `grid.data` per call) it delegates to `findPath` with `diagonal: true`, forwarding `maxIterations`/`heuristic`, so a weighted grid gets a cost-correct A\* result instead of a JPS path that ignored costs. Same corner rule as `findPath` (no diagonal step past a wall's corner, JPS's no-corner-cutting variant), so on a uniform grid it returns a path of `findPath`'s cost. Returns `PathResult \| null`. `JpsOptions`. |
| `NavMesh` / `NavMeshPolygon` / `Portal` / `createNavMesh(polygons)` | Convex-polygon navmesh; each `NavMeshPolygon` carries its own `portals` (shared-edge list), so `createNavMesh` takes only the polygon array. `findPolygonAt(mesh, x, y)`, `findNavMeshPath(mesh, start, end) → NavMeshPathResult \| null`. Used for non-grid bosses, large open zones. |

**Implementation notes:**

- Pure-data API: grids and navmeshes are plain objects, no classes. Heuristics are exported as named functions for tree-shake.
- `findPath`/`findPathJPS` return `PathResult.path` as an array of `{ x, y }` grid-coordinate points from start to end inclusive — not a flat packed array. `findNavMeshPath` returns `NavMeshPathResult.path` as an array of smoothed `Vec2` world-space waypoints, plus `corridor: number[]`, the polygon ids traversed.
- **`findPath` and `findPathJPS` share one corner rule: no corner cutting.** A diagonal step is taken only when both cardinal neighbours it passes are walkable. On the 3×3 grid with `(0,1)` and `(1,0)` blocked, both `findPath(grid, 0, 0, 1, 1)` and `findPathJPS` return `null`; with one of them blocked, both go round in two straight steps. On a uniform grid both return paths of the same cost (pinned by a randomised comparison in `packages/pathfinding/tests/jps.test.ts`). Up to 0.4.17 `findPathJPS` cut corners on uniform grids (#507).
- The open-set heap grows on demand (doubling). It was previously fixed at `min(width*height, 4096)` with unchecked pushes; because a typed-array out-of-range write is silently dropped, exceeding the cap corrupted the open set and returned a **valid-looking but non-optimal** path — no error, no NaN. Fixed in OSS-B18, regression-covered by `tests/heap-growth.test.ts`.
- `findPath` / `findPathJPS` keep their search scratch (g scores, came-from links, generation stamps — 16 bytes per cell — plus the open-set heap, 12 bytes per slot from `min(width*height, 4096)` slots) per `Grid` object in a WeakMap and reuse it on every later search of that grid, so a repeat search allocates no typed arrays unless its open set outgrows the kept heap (the heap keeps its grown size); a generation stamp per cell replaces the per-call fill. The scratch lives until the grid is garbage-collected. Pass the same `Grid` object (a fresh `{ width, height, data }` literal per call gets no reuse); a heuristic that re-enters a search on the same grid gets a temporary allocation. Pinned by `tests/scratch-reuse.test.ts`.
- `findNavMeshPath` keeps a per-mesh id index (a WeakMap per `NavMesh` object, rebuilt when the polygon list changes) and computes each polygon's centroid at most once per search into reused per-mesh scratch, instead of rebuilding the index per call and re-summing a centroid per visited polygon; mutating a mesh between searches is seen by the next search, as before. `findPathJPS` collects each expanded node's jump points in an 8-slot buffer kept in the grid's scratch, and its jump scan is iterative, so a long open corridor costs no stack depth (the recursive scan overflowed V8 at a 1×8192 corridor). Pinned by `tests/alloc-and-recursion.test.ts`.
- **Stability tier:** see the table in [`versioning-and-announcements.md`](../plans/versioning-and-announcements.md#stability-tiers) (the single source for every package's tier). Its consumer is a flareengine.dev demo, not a shipping game.

---

### `@flare-engine/dialogue`

Branching dialogue graphs with conditions, actions, variable interpolation, and a typewriter text-reveal helper. No rendering — pair with `@flare-engine/ui` (`DialoguePanel`) on the view side.

| API | Description |
| --- | --- |
| `DialogueGraph` / `DialogueNode` (union) | A graph is a `Map<NodeId, DialogueNode>` plus a `start: NodeId`. Node kinds: `LineNode` (speaker + text), `ChoiceNode` (player picks an `ChoiceOption`), `BranchNode` (predicate-driven `BranchArm[]`), `ActionNode` (fires a side effect via `ActionHandler`), `EndNode`. |
| `createDialogueGraph(start, nodes)` / `getNode(graph, id)` | Builders + lookup. |
| `DialogueRunner` / `createDialogueRunner(options?)` | Stateful runner. `DialogueRunnerOptions`: `{ conditions?: ConditionResolver, actions?: ActionHandler, onError?(err: DialogueError) }`. `ActionHandler` is `(key: string) => void \| Promise<void>`; its return value is ignored (see the notes below). The graph + variables are passed to `runner.start(graph, variables?)`, **not** the factory. Events are **Signals** on the runner: `onLine: Signal<DialogueLineEvent>`, `onChoice: Signal<DialogueChoiceEvent>`, `onAction: Signal<string>`, `onEnd: Signal<string>`. Drive with `advance()` / `selectChoice(index)` / `stop()`; read `state` / `currentNodeId` / `graphId`. `DialogueRunnerState` is a status union: `'idle' \| 'running' \| 'waiting-choice' \| 'ended'`. |
| `interpolate(text, variables)` | Interpolates `{var}` tokens against a `VariableBag` (`Record<string, string \| number>`); an unknown token passes through unchanged. |
| `createTextReveal(text)` / `updateTextReveal(state, dt, options?)` / `completeTextReveal(state)` / `resetTextReveal(state)` | Typewriter state machine — `createTextReveal` takes no options. `TextRevealState` exposes `visibleText: string` and `complete: boolean`. Per-frame options live on `updateTextReveal`: `TextRevealOptions` = `{ speed? (chars/sec, default 30), punctuationDelay? (extra seconds after `.!?:;`, default 0.15) }`. |

**Implementation notes:**

- Single hard dep: `@flare-engine/events` (`Signal`).
- `ConditionResolver` and `ActionHandler` are caller-supplied — the package owns no game state.
- The runner is synchronous and ignores what an `ActionHandler` returns. On an `ActionNode` it emits `onAction`, calls the handler, and continues to the node's `next` in the same call; a returned promise is not awaited, and nothing handles its rejection, so an async handler must catch its own errors.
- Used by Pan Tvardowski, a private consumer game, for the inter-zone dialogue card stack and boss banter.

---

### `@flare-engine/debug` (tree-shaken in prod)

- Collision bounds, entity origins, velocity vectors overlay
- `DebugOverlay` collects `drawRect` / `drawCircle` / `drawLine` commands for the frame, as a fresh object per call by default. `new DebugOverlay({ reuseCommands: true })` (`DebugOverlayOptions`) reuses pooled command objects instead, so none is created per call once warm; those objects change after `clear()`, so copy a command to keep it past the frame.
- FPS, entity count, draw calls, atlas usage stats
- `createStatsTracker()` — returns `StatsTrackerHandle`: `stats` (a `DebugStats`, the same object for the tracker's lifetime, updated in place), `updateFromClock(fps, rawDt, dt, frame)`, `setEntityCount(count)`, `setDrawCalls(count)`, `reset()` (all six fields to 0). Allocates nothing after creation.
- `createFpsWidget(opts?)` — formatter that consumes a `DebugStats` snapshot and exposes a compact one-line summary (`"60 FPS | 16.7ms | e:42 d:8"`) plus a multi-line breakdown. Rendering-agnostic: hosts draw the strings via Skia `canvas.drawText`, an RN `<Text>` overlay, or anything else.
- `createFrameBudget(opts)` — fps-ring watchdog + per-counter budget tracker. `opts` (exported as `FrameBudgetOpts`): `{ limits: FrameBudgetLimits; fpsThreshold?: number (default 55); ringSize?: number (default 180); onWatchdog?: () => void; debug?: boolean (default false) }`. Returns `FrameBudgetHandle`: `recordFrame(dtSec)` (writes into pre-allocated `Float32Array` ring, fires `onWatchdog` once when avg fps drops below threshold), `recordCounters(snapshot)` (copies values into a pre-allocated snapshot object in-place; warns on limit breach when `debug=true`), `getSnapshot()` (returns the same mutable object reference — zero-alloc), `getAvgFps()` (returns 0 until ring is full), `resetFpsRing()` (clears ring and re-arms watchdog). `FrameBudgetLimits` and `FrameBudgetSnapshot` are both `Record<string, number>`. Consumer's `onWatchdog` is opaque — no postfx dependency.
- `createBootTrace(label?)` — closure-local boot milestone recorder. Default `label` is `'boot-trace'`. Returns `BootTraceHandle`: `mark(name)` (records a named milestone; first call sets t=0 and starts the clock using `performance.now()` with `Date.now()` fallback), `dump()` (returns a log line `[<label>] total=<N>ms <a>-><b>=<N>ms …` matching the format consumed by the Pan Tvardowski repo's `scripts/parse-boot-trace.ts`, or `null` if no marks have been recorded), `reset()` (clears all state so the trace can be restarted), `getEntries()` (returns a snapshot copy of `BootEntry[]` — `{ name, t }` — safe to mutate without affecting internal state). `PerfSample` is out of scope. Designed to be engine-only promoted source; PT-side strip ships separately.
- `createPerfRecorder(opts?)` — scenario-level performance recorder for the benchmark harness. `opts` (exported as `PerfRecorderOpts`): `{ label?: string (default 'perf'); ringSize?: number (default 1800, = 30s @ 60fps) }`. Returns `PerfRecorderHandle`: `beginSection(name)` / `endSection(name)` bracket a named timing section — elapsed time is written into a pre-allocated `Float32Array` ring per section (zero-alloc after first call to a new section name); `recordFrame(counters?)` increments `frameCount` and accumulates optional per-frame counter values (min/max/sum, zero-alloc — no allocation per call after the counter key is first seen); `flush() → PerfReport` copies and sorts each section's ring to compute `{ count, min, max, mean, p50, p95, p99 }` (copy-sort on flush, not per frame), returns `PerfReport`; `reset()` clears all rings, counters, and `frameCount` without deallocating. `PerfSectionStats`: `{ name, count, min, max, mean, p50, p95, p99 }`. `PerfCounterStats`: `{ name, count, min, max, sum, mean }`. `PerfReport`: `{ label, durationMs, frameCount, sections: readonly PerfSectionStats[], counters: readonly PerfCounterStats[] }`.
- `emitPerfReport(report)` — writes a single-line tagged JSON entry `[perf-bench] {...}` to `console.log` for logcat / iOS unified-log capture. The sentinel tag `PERF_BENCH_TAG = '[perf-bench]'` is a named export for grep/parse stability.
- Pause, step-frame, slow-motion via `timeScale`
- Entity-inspector (tap to log components) — deferred

---

## Layer 4: Integration

### `@flare-engine/react`

**Web target.** The package runs on web unchanged — same import, same `<GameView>`, no `/web`
subpath and no platform-specific build output (the package ships a single bundled entry, so
`.web.tsx` file resolution is not available to it). `react-native-web >=0.20.0` and
`canvaskit-wasm >=0.40.0` are **optional** peer deps. A web host must `await LoadSkiaWeb(...)`
before mounting `<GameView>` and serve `canvaskit-wasm/bin/full/canvaskit.wasm` (the `full` build —
`LoadSkiaWeb` imports the `full` glue, so the base build is an ABI mismatch).

Scene capture is platform-branched internally: native uses RN-Skia's `usePictureAsTexture`
unchanged, while web captures into **one reused offscreen surface** and detaches the snapshot with
`makeNonTextureImage()`. This is a correctness requirement on web, not a tuning choice — RN-Skia's
web `MakeOffscreen` allocates an unreleased WebGL context per call, and a per-frame allocation trips
Chrome's 16-live-context cap and evicts the on-screen canvas. Both hooks still run on both platforms
so hook order never varies, but the web hook is now **imperative**: `GameView`'s `onPreRender` frame
callback calls its `capture(picture, width, height)` method directly instead of pushing the picture
through React state, and it is inert on native because nothing calls it there. The old reactive form
(a passive effect keyed on the picture value) caused a setState-in-a-passive-effect cascade that
tripped React's `NESTED_PASSIVE_UPDATE_LIMIT` and logged `Maximum update depth exceeded` on every
web load. The web capture path holds a FIFO retention ring of 3 images rather than a single slot:
RN-Skia's web `<Canvas>` paints on its own rAF, which fires after the capture, so releasing the
image on the next capture frees an object the canvas is still reading (BindingError + blank canvas).
Measured minimum safe depth is 3 (hold=1 and hold=2 both blank; hold=3 stable at 1378 frames).
Background: `docs/plans/web-target-2026-08.md` §12.

**PostFx on web.** On web the bound chain renders **inside the scene capture**, imperatively.
`GameView` compiles the passes at physical pixels (`w*pd × h*pd` — the offscreen surface's size, and
the space every SkSL `resolution` uniform must match) through `compilePostFxPasses` and hands them to
`capture(picture, width, height, passes)`, whose compositor runs them in place on the one cached
offscreen surface before the snapshot: one full-surface `BlendMode.Src` rect draw per pass, each
pass sampling a snapshot of the previous result as its `src` child, extra sampler children
(color-grading-lut) bound positionally after `src`, and every Skia object the pass created (pass
shader, child shaders, snapshot) released the same frame. The filtered result reaches `<Image>`
through the existing `makeNonTextureImage()` + retention ring, so no RN-Skia shader node is mounted
on web — `Skia.RuntimeShaderBuilder` and `ImageFilter.MakeRuntimeShaderWithChildren` (both throw
`Not implemented on React Native Web`) are never called, and no second surface or WebGL context is
created. `onRenderPostFx` + `setPostFxBinding` therefore work on web; `setPasses` still never fires
there, so the tree stays the plain `<Image>`. Native postfx is unchanged.

**WebGL context loss on web.** `GameView` listens for `webglcontextlost` (calling
`preventDefault()`) and `webglcontextrestored` on the on-screen `<canvas>`, which it finds with
`querySelector('canvas')` under its container `View`. At the restore, or on the first frame after a
loss when no restore has arrived by then, it disposes the scene capture (the next frame builds a new
offscreen surface) and remounts `<Canvas>` under a new `key`. A loss of only the capture surface's
context, such as a browser dropping it because the page holds too many, is repaired without a remount:
the next frame draws into a new offscreen surface. Native is unchanged.

| API                     | Description                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `<GameView>`            | Root component. Skia Canvas + game loop + input. Props: `config`, `onReady`, `style`, `children`, `safeArea?`. If `safeArea` is omitted, insets are read via `useContext` from `react-native-safe-area-context` (a required peer dep — a project without it fails to resolve at runtime) and fall back to `{ top: 0, right: 0, bottom: 0, left: 0 }` when no `<SafeAreaProvider>` ancestor is mounted. Unlike `useSafeAreaInsets()`, this never throws. `GameConfig.onRenderPostFx` is typed as `PostFxRenderHook` (receives `bridge` as 3rd arg). **Multi-touch:** GameView holds the RN responder for its container and routes all concurrent touches to `InputManager` via `nativeEvent.changedTouches`, each with its real `identifier` as the pointer id. Overlay controls (`<VirtualJoystick>`, `<VirtualButton>`) operate independently of this routing and do not conflict with it. |
| `<VirtualJoystick>`     | Overlay RN component. Props: `config?` (`VirtualJoystickConfig`), `onStateChange?`, `style?`. Skin slots: `base?: React.ReactNode` — replaces the default base-circle View (the outer View retains all touch responders; when absent, the translucent background is applied as well); `thumb?: React.ReactNode` — replaces the default knob View and inherits the drag-offset transform wrapper. Both slots default to the built-in appearance when absent (backward-compatible). The outer container always applies `alignItems:'center'` / `justifyContent:'center'` regardless of whether `base` is set — this is what anchors the `thumb` wrapper at the pad centre. Only the translucent background (`rgba(255,255,255,0.2)`) is suppressed when `base` is provided. Consumer contract: a passed-in skin node must carry its own explicit width/height — the transform wrapper around `thumb` is zero-size. `pointerEvents="none"` is applied by the engine to both slots; the consumer must not set it on the passed-in node, and the default knob is not a touch target either. **Touch tracking (ADR-0011):** the stick follows the finger that started the gesture, matched by `identifier` in `nativeEvent.touches`, in page coordinates from an origin taken at grant (`pageX − locationX`); other fingers' moves are ignored. It never reads a move's `locationX`, which Android measures against whatever view is under the finger. |
| `<VirtualButton>`       | Overlay RN component. Uses raw `onTouchStart`/`onTouchEnd`/`onTouchCancel` (not the RN responder system), so press and release fire regardless of which ancestor holds the responder. Enables simultaneous use with `<VirtualJoystick>`. Props: `onStateChange?`, `style?`, `children?`. |
| `<LoadingScreen>`       | Full-screen asset-preload overlay. Props: `progress` (0–1, clamped), `barColor?` (default `'#ffffff'`), `trackColor?` (default `'rgba(255,255,255,0.2)'`), `backgroundColor?` (default `'#000000'`), `style?` (applied to the outer container, after `backgroundColor`). Renders a progress bar only, no text. Pure RN Views so it works before `<GameView>` mounts its Skia canvas. |
| `useGame()`             | Returns the full `GameContextValue`: `{ world, camera, input, audio, assets, scenes, loop, renderer, batch }`      |
| `useEntity(query)`      | Subscribe to ECS query changes (returns a snapshot array; React re-renders on add/remove)                          |
| `useGameLoop(callback)` | Register a per-frame function on `loop.onUpdate`                                                                  |
| `useSafeArea()`         | Returns the `SafeArea` insets `{ top, right, bottom, left }` from the nearest `<GameView>`. Throws `'useSafeArea must be used inside a <GameView>'` if called outside one. |
| `SafeArea`              | Type: `{ top: number; right: number; bottom: number; left: number }`. Device safe-area insets in logical pixels. |
| `SafeAreaContext`       | `React.Context<SafeArea \| null>`. Provided by `<GameView>`; `null` outside it. Prefer `useSafeArea()` for direct consumption. |
| `PostFxRenderHook`      | `(ctx: GameContextValue, canvas: unknown, bridge: SkiaFrameRenderer \| null) => void`. Callback type for `GameConfig.onRenderPostFx`. The `bridge` arg exposes `setPostFxBinding(runtime, chain)` so the hook can register the runtime and chain for the current frame. `bridge` is `null` only on future non-Skia render paths. |
| `RenderHook`            | `(ctx: GameContextValue, canvas: unknown) => void`. Callback type for `GameConfig.onRenderBackground`. |
| `SkiaFrameRenderer`     | Interface returned by `createSkiaFrameRenderer`. Methods: `beginFrame(w, h, time?)`, `drawAtlas(image, commands, colors?)` (per-sprite colour — see `FrameRenderer.drawAtlas` under `@flare-engine/render`; RN Skia's canvas receives the numeric Modulate blend mode and the `[r, g, b, a]` colour array as is), `setImageSampling(image, sampling)`, `setPostFxBinding(runtime, chain)`, `hasPostFxBinding(): boolean`, `buildPostFxPasses(runtime, chain, w, h): readonly PostFxPassDescriptor[]`, `compilePostFxPasses(runtime, chain, w, h): readonly FrameRendererCompiledPass[]`, `endFrame(): SkPicture \| null`. `hasPostFxBinding` returns true only when the bound runtime is non-null, supported, has a `buildPass` method, and a chain is bound — it never calls `runtime.buildPass`, so it is safe on web. `compilePostFxPasses` returns `runtime.buildPass`'s compiled passes as built (packed `Float32Array` uniforms) — what the web composite draws from; `buildPostFxPasses` derives from the same passes a `PostFxPassDescriptor` per pass keyed by SkSL uniform name for use with JSX `<RuntimeShader>`. Both resolve `runtime ?? bound`, `chain ?? bound` and return an empty array when the runtime is null, unsupported, has no `buildPass`, or the chain has no enabled effects. |
| `SkOffscreenCanvasLike` | Structural canvas interface. `drawPicture(p)`, `drawImageRect(img, src, dst, paint)`, `drawRect(rect, paint)`, `clear(color)`. Returned by `SkOffscreenSurfaceLike.getCanvas()`. |
| `SkOffscreenSurfaceLike` | Structural interface for offscreen Skia surfaces — what `SkiaModuleLike.Surface.Make` and `Surface.MakeOffscreen` return. `getCanvas(): SkOffscreenCanvasLike; makeImageSnapshot(): SkImageLike; flush(): void`. Used by `renderShapesToImage`. `flush()` must run before `makeImageSnapshot()` on GPU-backed surfaces, otherwise the snapshot may capture uninitialised texture content. Distinct from `@flare-engine/assets`' `SkSurfaceLike`, whose canvas is `SkCanvasLike` and which has no `flush`. |
| `ShapeRect`             | `{ x, y, w, h, color: number }` — axis-aligned rect with ARGB-packed color (`0xAARRGGBB`). Input to `renderShapesToImage`. |
| `RenderShapesOpts`      | `{ width, height, clearColor: number, shapes: ReadonlyArray<ShapeRect> }` — options for `renderShapesToImage`. `clearColor` is ARGB-packed. |
| `renderShapesToImage`   | `(skia: SkiaModuleLike, opts: RenderShapesOpts) => SkImageLike \| null` — renders solid rectangles onto a fresh surface from `skia.Surface.Make(width, height)` and returns the detached snapshot (`makeNonTextureImage()` when the snapshot has it, the raw snapshot otherwise). Returns `null` when `skia.Surface` is absent or `Make` returns `null`. Surface is not cached. It does not call `flush()`: RN-Skia's `Surface.Make` returns a CPU-backed surface, and the flush requirement on `SkOffscreenSurfaceLike` applies to GPU-backed ones (`Surface.MakeOffscreen`). |
| `PostFxRuntimeLike`     | Structural runtime interface. `supported: boolean` gates activation. Optional `buildPass(chain, w, h): readonly CompiledPassLike[]` — when present, `buildPostFxPasses` maps the results into `PostFxPassDescriptor[]` for the JSX `<Image><RuntimeShader/></Image>` chain in GameView. |
| `useOverlayFade(visible, durationMs?)` | `visible: boolean`, `durationMs = 300`. Returns opacity `[0,1]` animating toward `visible ? 1 : 0` via rAF. In non-DOM environments (`typeof requestAnimationFrame === 'undefined'`, e.g. Bun tests) snaps instantly to the target — no `setInterval` fallback. A `durationMs` that is not greater than 0 (zero, negative or `NaN`) reaches the target on the first animation frame and schedules no further frame. Does NOT use `useGame()`/`useGameLoop()`; overlays live outside `<GameView>`. |
| `useCountUp(target, durationMs?)` | `target: number`, `durationMs = 600`. Animates from the value currently displayed to the new `target` using `easeOutCubic` from `@flare-engine/math`, so a `target` change mid-animation continues from the in-between value. Same rAF + no-rAF-snap pattern as `useOverlayFade`, including a `durationMs` that is not greater than 0 reaching `target` on the first animation frame. |
| `useSignalState<T>(signal, initial)` | `signal: Signal<T>` (from `@flare-engine/events`), `initial: T`. Subscribes via `signal.add(setter)` on mount and unsubscribes on cleanup using the returned disposer. Returns latest emitted value. |

### `@flare-engine/render-web`

Web-integration bridge — the web analog of `@flare-engine/react`: it composes `render`'s neutral frame-renderer backend with the `postfx` runtime via CanvasKit-WASM. Peer-dep `canvaskit-wasm >=0.40.0` (optional — tree-shaken when unused). No `@shopify/react-native-skia` import. `loadCanvasKit` / `createWebSurface` / `createWebSkiaModule` are the **pure CanvasKit backend** for `@flare-engine/render`; `createPostFxSurface` is the **bridge piece** that additionally composes the `@flare-engine/postfx` runtime (its `render → postfx` edge is a legal downward Layer-4 dependency).

| API | Description |
| --- | --- |
| `loadCanvasKit(wasmUrl, onProgress?, options?)` | Singleton loader. Reads wasm binary from `wasmUrl` (absolute URL or filesystem path), which must serve the **full** binary `canvaskit-wasm/bin/full/canvaskit.wasm` (with Vite: `import wasmUrl from 'canvaskit-wasm/bin/full/canvaskit.wasm?url'`) — the loader imports the full glue, and the non-full `canvaskit-wasm/bin/canvaskit.wasm` does not load with it. A rejection that is not an `Error` is wrapped in an `Error` whose message names that mismatch as the likely cause and whose `cause` is the original value; an `Error` rejection passes through unchanged. A response that is not 2xx rejects with an `Error` naming the URL and the status (`loadCanvasKit: GET /canvaskit.wasm returned 404`), without calling `onProgress` or falling back to CanvasKit's own loader. When `fetch` is absent, or cannot read `wasmUrl` (a filesystem path under Node), CanvasKit's own loader reads it. The downloaded bytes reach CanvasKit both as `wasmBinary` (read by the ≤0.40 glue) and through a Blob URL returned from `locateFile` (the 0.41+ glue ignores `wasmBinary` and fetches `locateFile()` itself), revoked after init, so the wasm is downloaded once; if that init rejects, the fallback to `wasmUrl` remains. A later call with the same `wasmUrl` (exact string equality) returns the same promise and calls `onProgress(1)` immediately; a later call with a different `wasmUrl`, while a load is in flight or has succeeded, rejects with an `Error` naming both URLs and does not call `onProgress`. `options: LoadCanvasKitOptions` tunes the load's failure bounds. `deadlineMs` (default 45000) is the hard ceiling on the whole load. `stallMs` (default 15000) aborts the *streaming fetch* if no bytes arrive for that long — on abort, `init()` falls back to CanvasKit's own (unbounded) loader for that one retry, so `stallMs` alone does not bound the total load; only `deadlineMs` does. A successful load is cached for the module's lifetime; a **failed** load is not cached, so a later call retries instead of being stranded on the earlier rejection. Returns `Promise<CanvasKit>`. |
| `LoadCanvasKitOptions` | `{ stallMs?: number; deadlineMs?: number }`. |
| `createWebSkiaModule(kit)` | Returns a `FrameRendererModule` backed by CanvasKit. Adapter differences handled internally: `drawAtlas` flattens `RectLike[]`/`RSXformLike[]` to grow-only `Float32Array` scratch buffers and passes CanvasKit a view of the first `n` sprites of each, cached per run length `n` — a run length seen before builds no new view, and the cache is dropped whenever the buffers grow; per-sprite colours — when the renderer passes `colors` (a coloured run), each `[r, g, b, a]` is packed to one ARGB integer in a grow-only `Uint32Array` scratch buffer and CanvasKit receives a view of the first `n`, cached per run length exactly as the rect and transform views are, together with `BlendMode.Modulate`; an uncoloured run still passes `null` for both, as before; `PictureRecorder().beginRecording()` returns the same `DrawSurfaceLike` object on every call for a given recorder, re-pointed at the new recording's canvas, so it is valid only between `beginRecording` and the matching `finishRecordingAsPicture` and must not be kept across recordings; `rotate` takes degrees (the `CanvasLike`/`DrawSurfaceLike` contract) and forwards verbatim to CanvasKit — `render`'s camera seam converts radians → degrees once; `ColorFilter.MakeBlend` maps numeric mode literals to CK `BlendMode` enum entries; `RSXform` objects carry `scos/ssin/tx/ty` readable fields; sampling — `drawAtlas`'s optional 7th `sampling` argument (`SamplingOptionsLike`, `filter` 0 = Nearest, otherwise Linear) maps to CanvasKit's `drawAtlas` sampling argument as one of two `FilterOptions` pre-created per module with `MipmapMode.None`, and is omitted when the renderer passes none (the call is unchanged); `drawImageRectOptions(image, src, dst, filterMode, mipmapMode, paint)` fills the same LTRB scratch buffers as `drawImageRect`, maps `filterMode` 0 → `FilterMode.Nearest` / otherwise `Linear` and `mipmapMode` 0/1/2 → `MipmapMode.None`/`Nearest`/`Linear`, and calls CanvasKit's `drawImageRectOptions`. Pass to `createFrameRenderer` from `@flare-engine/render`. |
| `createWebShapeSkia(kit)` | Returns a `WebShapeSkia`: a CanvasKit-backed stand-in for the react-native-skia `Skia` handle, limited to what `@flare-engine/shapes` reads, so `bakeShapeAtlas(createWebShapeSkia(kit), specs, scale)` runs on web. `Surface.Make(width, height)` is the binding to CanvasKit's offscreen CPU surface (`kit.MakeSurface`, no WebGL context needed) and returns a `WebShapeSurface` `{ getCanvas(), makeImageSnapshot(), dispose() }` or `null`; `makeImageSnapshot()` flushes first. `Paint()` returns an anti-aliased `WebShapePaint` whose `setStyle(0 \| 1)` maps to `PaintStyle.Fill` / `Stroke`; `Path.Make()` / `Path.MakeFromSVGString(d)` return a mutable `WebShapePath` built on `PathBuilder` (CanvasKit 0.41+) or on the mutable `Path` of 0.40; `XYWHRect` returns CanvasKit's LTRB `Float32Array`. CanvasKit objects are not garbage-collected: the handle tracks every paint and path it creates and `surface.dispose()` frees them with the surface, which `bakeShapeAtlas` calls after its snapshot. The snapshot image is the caller's to `delete()`. Meant for baking — used to call `drawShape` every frame with no surface to dispose, those objects accumulate. |
| `createWebFrameRenderer(kit)` | `createWebFrameRenderer(kit: CanvasKit): FrameRenderer`. The web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer` — a thin composition `createFrameRenderer(createWebSkiaModule(kit))` (from `@flare-engine/render`), so the frame-renderer body stays backend-neutral and shared with native. Presentation (replaying `endFrame()` onto a CK surface + flushing, then deleting the picture, which the caller owns) is the consumer's job — pair with `createWebSurface` or `createPostFxSurface`. |
| `createWebSurface(kit, canvas)` | Returns `WebSurface \| null` — `{ canvas: CanvasLike, ckCanvas: Canvas, flush(), dispose() }`. Creates a WebGL-backed CanvasKit surface for the given `<canvas>` element. `canvas` wraps the on-screen canvas as `CanvasLike` (unpacks packed-ARGB `clear(color: number)` to Float32Array for CK) — pass to `Renderer.setCanvas()`; `ckCanvas` is the same canvas as CanvasKit's `Canvas`, for presenting an `endFrame()` picture via `drawPicture`. Nothing appears until `flush()`; `dispose()` deletes the GPU surface, its GPU context and the WebGL context handle, and the same `<canvas>` can then be given to `createWebSurface` again. Returns `null` when WebGL is unavailable. |
| `PostFxSurface` | Interface: `width`, `height`, `sceneCanvas(): Canvas \| null`, `onscreenCanvas(): Canvas \| null`, `clear(bgRgb)`, `fadeTrail(bgRgb, alpha)`, `composite(globalIntensity?)` (runs the chain at `chain.globalIntensity`; the optional argument writes a new value into the chain — omit it so an a11y `setMotionScale` holds), `flush()`, `resize(w, h)`, `isLost(): boolean`, `dispose()`. `sceneCanvas()`/`onscreenCanvas()` return `null` while the WebGL context is lost. The surface owns its WebGL context explicitly (`GetWebGLContext`/`MakeWebGLContext`/`MakeOnScreenGLSurface`) and self-heals: `webglcontextlost` marks it lost and no-ops `clear`/`fadeTrail`/`composite`/`flush`; `webglcontextrestored` rebuilds the context and surfaces on the same canvas and re-clears to the last background. `isLost()` reports the current state for a host-side fallback. `dispose()` frees the `GrDirectContext` and the context handle along with the surfaces. The composite blit uses `Src` blend mode so a pass cannot composite stale ping-pong content. |
| `createPostFxSurface(kit, canvas, chain)` | **Bridge piece.** Returns `PostFxSurface \| null`. Creates a pair of offscreen surfaces (scene + ping-pong) plus a WebGL onscreen surface, and runs the caller-supplied `@flare-engine/postfx` `EffectChain` at composite time. Pass a new empty `EffectChain()` for a passthrough surface. |

**Typical web setup:**
```ts
import { createFrameRenderer } from '@flare-engine/render';
import { createWebSkiaModule, loadCanvasKit } from '@flare-engine/render-web';

declare const width: number;
declare const height: number;
declare const time: number;

const kit = await loadCanvasKit('/assets/canvaskit.wasm');
const mod = createWebSkiaModule(kit);
const renderer = createFrameRenderer(mod); // backend-neutral body from @flare-engine/render
renderer.beginFrame(width, height, time);
// … draw sprites via renderer.drawAtlas(image, commands) …
const pic = renderer.endFrame();
// replay `pic` onto a CanvasKit surface via drawPicture
```

### `@flare-engine/ui-fx`

Animated wrappers for React Native, react-native-web and React DOM components: enter, exit and press presets on an app's own components, keyed lists, a modal, a toaster and a tooltip, and snapshot effects drawn on a Skia (native) or CanvasKit (web) overlay. First published in `0.5.0`, as **Beta**: it may change in any minor ([stability tiers](../plans/versioning-and-announcements.md#stability-tiers)). Design and rationale: [ui-fx-2026-11.md](../plans/ui-fx-2026-11.md). Quickstarts and the support matrix: [packages/ui-fx/README.md](../../packages/ui-fx/README.md). Task guides: the `ui-fx-*` files in [docs/recipes/](../recipes/).

Six entries. Every one also exports `UI_FX_ENTRY`, a string constant naming the entry that was resolved. Every one but `./core` is a client module (`'use client'`), so a Server Component can render its components and call the preset factories of `./core`.

| Entry | `UI_FX_ENTRY` | For | Imports |
| --- | --- | --- | --- |
| `.` | `'rn'` | React Native and react-native-web components | `react-native`, `react-native-reanimated`, `react-native-worklets`. Never Skia. |
| `./dom` | `'dom'` | React DOM components | `react-dom`. Never `react-native`, Reanimated, Skia or CanvasKit. |
| `./core` | `'core'` | Presets, timelines, registry and the maths under them | `@flare-engine/math` only. No React. |
| `./fx` | `'fx-native'` / `'fx-web'` | The snapshot-effect host. Conditional exports: `react-native` resolves the RN-Skia file, `browser` and `default` the CanvasKit file. | Native: `@shopify/react-native-skia`, Reanimated, worklets. Web: `canvaskit-wasm` types, `@flare-engine/render-web`. |
| `./flash-list` | `'flash-list'` | `FlareFlashList` | The only entry that imports `@shopify/flash-list`. |
| `./legend-list` | `'legend-list'` | `FlareLegendList` | The only entry that imports `@legendapp/list`. |

One more export is no module: `./dom.css`, a style sheet for `./dom`, described under that entry.

**Two kinds of preset.** A _live_ preset (`fade`, `slide`, `press`, `flip`, `emerge` with `variant: 'live'`, a `defineLivePreset` preset) animates the element's own style and needs only a `FlareProvider`. A _snapshot_ preset (`shatter`, `disintegrate`, `dust`, `iris`, `emerge` with `variant: 'shader'`, a `shaderEffect`) captures the element, hides it and animates the capture on an overlay; it needs a `FlareFxHost` above the element, and on the web a rasterizer. Where a snapshot preset cannot play (no host, no capture, reduced motion) the element plays `liveFallbackOf(preset)` instead.

**Conventions.** Times are seconds. Angles are degrees of travel, 0° up and clockwise, with screen y pointing down (90° is +x, 180° is +y). An `OriginSpec` is `'center'`, `'press'` (the press point, or the centre without one) or `{ x, y }` in 0..1 of the element's box. Preset factories validate their options and throw a `RangeError` naming the field; what they return is deeply frozen.

#### The element options (`.` and `./dom`)

Every Flare component takes its host's props plus `FlareElementOptions`:

| Option | Type | Description |
| --- | --- | --- |
| `enter` | `PresetRef` | Played when the element mounts. An element that hydrates server-rendered markup is on screen already: it starts out entered and plays none, unless it has a `progress`. |
| `exit` | `PresetRef` | Played when the element is removed by what owns its presence (a `FlarePresence`, a Flare list, `FlareModal`, `FlareToaster`, `FlareTooltip`), or pressed with `exitOn: 'press'`. A conditional render outside a `FlarePresence` unmounts the element without playing it. See "Presence" below. |
| `press` | `PresetRef` | The pose blended in while the element is pressed, and out on release. |
| `exitOn` | `'press' \| 'never'` | `'press'` starts the exit when a press completes; the element then renders nothing once the exit has ended. Needs a host that reports presses (`onPress` on native, a click on DOM). |
| `holdSpace` | `boolean` | Keep the element mounted and hidden, holding its space, until a snapshot exit ends. |
| `progress` | `ProgressSource` | `{ readonly value: number }`: an external clock in 0..1 that replaces the effect's own. A scrubbed play has no end of its own. On native pass a Reanimated shared value, which the animated style reads on the UI thread; on the web any object works, read once per animation frame. Not used by `swap()`. |
| `reduceMotion` | `'system' \| 'always' \| 'never'` | Default `'system'`, which reads the provider's `ReducedMotionSource`. A preset's own `reduceMotion` wins. |
| `onEntered` | `() => void` | The enter ran to its end. |
| `onExited` | `(finished: boolean) => void` | Once per exit: `true` when it completed (also when an ancestor unmounted the element mid-exit), `false` when the element came back before handoff. |
| `onFx` | `(e: FxEvent) => void` | `FxEvent = { phase: 'start' \| 'end'; cause: 'enter' \| 'exit' \| 'play'; finished: boolean }`. |

While an element exits it takes no touches or pointer events and is hidden from the accessibility tree.

#### `.` — React Native and react-native-web

| API | Description |
| --- | --- |
| `FlareProvider(props: FlareProviderProps)` | The root: gives the elements below it their preset registry, reduced-motion source and writing direction, and renders the overlay layer, an absolute fill above `children` that lets touches through. Mount it where it fills the screen. Props: `children?`, `registry?: PresetRegistry` (default: an empty one of its own), `reducedMotion?: ReducedMotionSource` (default: the OS setting), `rtl?: boolean` (default `I18nManager.isRTL`). |
| `createFlareComponent<C>(component: C): FlareComponent<C>` | Wrap a component so it takes the element options. Call once, at module scope. `C` must pass its `ref` and the host props it is given (`style`, `pointerEvents`, `onLayout`, the touch handlers, the accessibility props) on to one host view. The animated style comes last in `style` and owns `opacity` and `transform`. The press point is read from `onTouchStart`. On react-native-web `C` is used as it is and animated through the Web Animations API; its `ref` must reach a DOM node. Under a `FlareFxHost` on native, `C` is rendered inside two more views. The inner one is the capture root (`collapsable={false}`, larger than `C` by `CAPTURE_PADDING` on every side with a negative margin of the same size). The outer one hides `C` through an opacity of 0 until its enter plays and while a snapshot effect draws in its place, so the animated style's `opacity` is then the preset's alone. Without a host, and on react-native-web, nothing is rendered around `C` and no style is moved. **A `C` its parent sizes or places:** when `style`, flattened, has a `flex` or `flexGrow` above 0, `position: 'absolute'`, or a percent `width` or `height`, the outer view takes the styles that size or place `C`, and the capture root and `C` fill it; a pressable's `style` function is read as it is when not pressed. The outer view is given, from the flattened style, `flex`, `flexGrow`, `flexShrink`, `flexBasis`, `alignSelf`, `position`, the insets (`top`, `right`, `bottom`, `left`, `start`, `end` and the `inset*` keys), `width`, `height`, the minimum and maximum sizes, the margins, `aspectRatio`, `zIndex` and `display`. `C` gets the rest of `style`, then `flexGrow: 1, flexShrink: 1`, and the capture root has `flexGrow: 1, flexShrink: 1` beside its padding and margin. Where that `style` has a percent `width` and no `height`, or a `height` of `'auto'`, the outer view and the capture root also get `flexDirection: 'row'`, so the root and `C` grow along the width and the outer view is as high as its content. This was measured on Android through the wrapper: of 100 layouts of `FlareView` and `FlareText` under a `FlareFxHost`, 94 were as with a plain `View` and `Text`. The insets `top`, `right`, `bottom` and `left`, the minimum and maximum sizes and `aspectRatio` were among the styles; the logical insets and margins, `inset*`, `zIndex` and `display` were not. **A `C` that sets its width or where it stands:** a `C` the parent does not size or place that way, whose `style`, flattened and read the same way, has any of these keys with a value other than `undefined`, gives the outer view every one of them it has: `alignSelf`, `flexShrink`, `flexBasis`, the margins, `width`, `minWidth`, `maxWidth`, `position`, the insets (`top`, `right`, `bottom`, `left`, `start`, `end` and the `inset*` keys), `zIndex` and `display`. `C` gets the rest of `style`, its height among it, then `flexShrink: 1`, and the capture root has `flexShrink: 1` beside its padding and margin; neither grows. `C` then has no margin and no inset of its own inside the capture root: a snapshot effect is drawn as if `C` stood at `CAPTURE_PADDING` from the left and the top of the root, and a margin or an inset that `C` kept would shift what is drawn by its size. A `zIndex` on the outer view orders `C` among its siblings, which one on `C` inside that view would not. **Any other `C`** keeps its whole `style`, and the outer view has no layout style: it is as large as `C`, and a parent that centres its children centres `C`. React Native keeps Yoga's legacy `StretchFlexBasis` behaviour, under which a capture root that grows makes an outer view of no set height as high as its parent allows, so `C` would stand at the start of a column that centres it. Two cases in a row are therefore not laid out as on a plain `View`. A `C` with no height of its own that the parent does not size or place is as high as its content, where a `View` is stretched to the height of the row, with `alignSelf: 'stretch'` too. And a `C` with a `flex` or `flexGrow` above 0 and no height of its own is stretched to the height of the row also when the row centres its children and has a set height, where a `View` is as high as its content and centred. One case in a column is not laid out as on a plain `View` either: a `C` with a `flexShrink` above 0 and a `flexBasis` is as high as its content. Two of `flexShrink: 1, flexBasis: 200` in a column 300 high are 150 high each as `View`s; through the wrapper the second was 40 high. In the row of a recycling list nothing is moved: the outer view and the capture root fill the view the list renders the row in. **A live `emerge` on native.** While one is the last preset played, `C` is given one more child after its own: a view over all of `C`, with insets of minus its border widths, the corner radii of `style` and no touches. It is both the darkening and the shadow: for a brightness `b` and a shadow of opacity `s` its opacity is `1 − b·(1−s)` and its colour the shadow colour times `s` over that opacity, which over an opaque pixel is what the brightness and then the shadow give. Such a host is never given a `filter`, so the app's own stays; what of a child overhangs `C` is not darkened; a `C` that does not render its `children` neither darkens nor shows a shadow. A shadow colour other than black was tried on a device, a blue one, and blended as it should. **Filtered hosts:** two kinds of host darken through `filter: [{ brightness }]` in the animated style instead. The first is a `C` that clips its children to the inside of a border, where the overlay would leave the border bright: one whose flattened `style` has an `overflow` other than `'visible'` and a border wider than 0 on any side, which is `borderTopWidth`, `borderRightWidth`, `borderBottomWidth` or `borderLeftWidth`, each `borderWidth` where it is not set, or `borderStartWidth` or `borderEndWidth`; a pressable's `style` function is read as it is when not pressed. It keeps its overlay, which draws the shadow alone: a view in the shadow colour whose opacity is the shadow's. A `style` that starts or stops clipping so while `C` is mounted may leave the `filter` or the overlay colour it had. The second is a `Text`, an `Image`, and a host whose `children` are a function, which get no overlay and no shadow. The `filter` is set from the first live `emerge` on for as long as the element is mounted, at `brightness: 1` when nothing darkens it, and overrides the app's own `filter`. React Native treats a view with the key as filtered whatever its value: on React Native 0.88.1 a child that overhangs such a view was cut off from the first `emerge` on, and `filter: []` did not bring it back; a host of the first kind clips its children by its own `overflow` already. A `filter` darkens a view with its children, so on a host of the first kind it darkens the shadow as well, where the overlay of any other host has the shadow over the darkened colour. With the default black shadow the two look the same: on a Pixel 7 with React Native 0.88.1 the inside of the two had the same colour to within 2 of 255, and the border of a host of the first kind darkened with the rest. A shadow colour other than black starts black on a host of the first kind: there a shadow of `#1565ff` and opacity 1 started at (0, 0, 0), and at (18, 85, 218) on another host; the two were the same again at the end. React DOM and react-native-web darken through a CSS `filter`, which does not clip. It darkens an element with its children, the shadow overlay among them, so a shadow colour other than black starts black on every host there, with or without a border and `overflow: 'hidden'`. This was measured on 2026-12-17 in Chromium, Firefox and WebKit, with `FlareDiv` and `FlareView`: a shadow of `#1565ff` and opacity 1 on a box of `#f4a52a` started at (0, 0, 0). The shadow colour shows only as the box brightens. The shadow is a gradient that crosses the box: in Chromium, 2 s into an `emerge` of 3 s, the far corner of a box without a border was (22, 56, 123), and (12, 8, 2) with a black shadow, while the middle was (128, 86, 22) with either; the two were the same at the end, (244, 165, 42). |
| `FlareComponent<C>` / `FlareHostProps<C>` | `FunctionComponent<FlareHostProps<C> & FlareElementOptions>`; `FlareHostProps<C>` is the props of `C`, with the `ref` of a class component. |
| `FlareView` / `FlareText` / `FlareImage` | `createFlareComponent` of `View`, `Text` and `Image`. |
| `FlarePressable` | A `Pressable` with the element options; the press point is read from `onPressIn`. A `style` that is a function is supported. On native the wrapper calls it, with `{ pressed }`: `true` from `onPressIn` until `onPressOut`, a cancelled press included, and `false` once the element exits. The `Pressable` gets what the function gave, before the animated style, and the overlay of a live `emerge` takes its insets and corner radii from it. The capture root reads the function as not pressed, so a press does not change whether it grows. A press renders the element again only when `style` is a function. On react-native-web the `Pressable` is still given a function and calls it with its own state, `hovered` and `focused` included; while a preset sets a transform origin, that function returns what the caller's gave and then the origin. |
| `FlareButton(props: FlareButtonProps)` | A `FlarePressable` that can take its content as `label?: string`, rendered as an unstyled `Text` in place of `children`. |
| `useFlareFx(): FlareFx` | Imperative effects on one Flare component. `FlareFx = { ref: RefObject<ComponentRef<typeof View> \| null>; play(p: PresetRef): Promise<boolean>; prepare(): Promise<boolean>; swap(update: () => void, preset: PresetRef): Promise<boolean> }`. Put `ref` on the component. See "Imperative effects" below. |
| `FlareFlatList<T>(props: FlareFlatListProps<T>)` | A `FlatList` whose rows enter and exit. `FlareFlatListProps<T> = FlatListProps<T> & { keyExtractor: (item: T, index: number) => string; enter?: PresetRef; exit?: PresetRef; stagger?: number; animateInitial?: boolean }`. See "Lists" below. |
| `FlareItem(props: FlareItemProps)` | A list row keyed on the identity of its item: a `FlareView` around `children`. Props: `itemKey: string`, `enter?`, `exit?`, `holdSpace?`, `children?`. Inside a `FlareFlatList` it plays `enter` the first time `itemKey` is mounted in that list, not again when the list re-mounts a row scrolled away. A change of `itemKey` starts the row over. |
| `FlarePresence(props: { children?: ReactNode })` / `usePresence(): [isPresent: boolean, release: () => void]` | Lets a keyed child that is rendered conditionally play its `exit` before it unmounts. See "Presence" below. |
| `FlareModal(props: FlareModalProps)` | `children` in a transparent React Native `Modal` over a black backdrop, with no styling of its own. See "Modal, toaster, tooltip" below. |
| `FlareToaster(props: FlareToasterProps)` | Renders the toasts of a store in the provider's overlay layer. On native that layer is above the provider's children, a `FlareFxHost` among them, so the pieces of a toast's snapshot exit draw behind the toasts and tooltips still showing and above the rest of the screen (seen on Android; iOS not run). The web is read from the source, not checked in a browser. On react-native-web the host's canvas is appended to `document.body` after the app's root with a `z-index` of 2147483646, so the pieces should draw above the toasts and tooltips. On React DOM the stack and the bubble take the largest `z-index`, 2147483647, so the pieces should draw behind them. |
| `toast` / `createToastStore(): ToastStore` | `toast(message, o?)` shows a toast in the default store and returns its id; `toast.dismiss(id?)` removes one, or all. `ToastFunction` is its type. |
| `FlareTooltip(props: FlareTooltipProps)` | `content` in a bubble beside `children`. |
| Types | `FxEvent`, `ProgressSource`, `ReducedMotionSource`, `FlareElementOptions`, `FlareProviderProps`, `FlareButtonProps`, `FlareItemProps`, `FlareFlatListProps`, `FlareModalProps`, `FlareToasterProps`, `FlareTooltipProps`, `TooltipTrigger`, `ToastOptions`, `ToastQueueMode`, `ToastRecord`, `ToastStore`, `ToastFunction`, `FlareFx`. |

`ReducedMotionSource = { get(): boolean; subscribe(cb: (v: boolean) => void): () => void }`.

#### `./dom` — React DOM

The same surface for plain React DOM. Elements are animated through the Web Animations API: the transform adds to the element's own, and the opacity replaces its own while a preset's animations are on the element. An effect that ends with the element at rest (an enter, an exit run back to its start, a press let go) has its animations cancelled there, and the element is back on its own styles; an exit, an effect that follows `progress` and a held press keep theirs. The same holds on react-native-web. What that makes of the element in CSS is in the README, under [What an element is while it animates on the web](../../packages/ui-fx/README.md#what-an-element-is-while-it-animates-on-the-web).

| API | Description |
| --- | --- |
| `FlareProvider(props: FlareProviderProps)` | As on `.`, but it renders no element of its own, and its overlay portals into `document.body`, once the page has hydrated. `reducedMotion` defaults to the `prefers-reduced-motion` media query and `rtl` to `false`. |
| `createFlareComponent<T extends FlareHost>(host: T): FlareComponent<T>` | `FlareHost = keyof JSX.IntrinsicElements \| JSXElementConstructor<never>`: a tag name or a component. A component must pass its `ref` and the host props it is given (`style`, `aria-hidden`, the pointer handlers, `onClick`) on to one DOM element. The press point is where `onPointerDown` landed; a click completes a press. |
| `FlareComponent<T>` / `FlareHostProps<T>` | As on `.`; `FlareHostProps<T>` of a tag is `JSX.IntrinsicElements[T]`. |
| `FlareDiv` / `FlareSpan` / `FlareButton` / `FlareImg` / `FlareLi` | `createFlareComponent` of `'div'`, `'span'`, `'button'`, `'img'` and `'li'`. |
| `useFlareFx<E extends Element = HTMLElement>(): FlareFx<E>` | As on `.`, with `ref: RefObject<E \| null>`. |
| `FlareList<T>(props: FlareListProps<T>)` | A keyed list whose rows enter and exit. `FlareListProps<T> = { items: readonly T[]; keyOf: (item: T) => string; render: (item: T, key: string) => ReactNode; as?: keyof JSX.IntrinsicElements; enter?: PresetRef; exit?: PresetRef; stagger?: number; animateInitial?: boolean }`. The container is `as` (default `'ul'`); a row is an `<li>` in a `ul`, `ol` or `menu` and a `<div>` in anything else. Rows that move into the gap a released row leaves are animated there. |
| `FlarePresence` / `usePresence` | As on `.`. |
| `FlareModal(props: FlareModalProps)` | `children` in a modal `<dialog>` shown with `showModal()`, over a black backdrop. The browser's own `dialog::backdrop` is not the modal's backdrop; style it away under `dialog[data-flare-modal]::backdrop`. `FlareModalProps` is this entry's own type: the props of `.` and the five marked `./dom` only in "Modal, toaster, tooltip" below. |
| `FlareToaster` / `toast` / `createToastStore` / `FlareTooltip` | As on `.`. The toaster's stack and the tooltip's bubble are fixed elements portalled into `document.body`, or into a modal's dialog when inside one. The bubble has `role="tooltip"` and is named by `aria-describedby`. |
| Types | `FxEvent`, `ProgressSource`, `ReducedMotionSource`, `FlareElementOptions`, `FlareProviderProps`, `FlareHost`, `FlareListProps`, `FlareModalProps`, `FlareToasterProps`, `FlareTooltipProps`, `TooltipTrigger`, `ToastOptions`, `ToastQueueMode`, `ToastRecord`, `ToastStore`, `ToastFunction`, `FlareFx`. |

**Styles in served markup, and `./dom.css`.** No component of `./dom` renders a `style` attribute of its own on a server, or in the render that hydrates: a Content-Security-Policy without `'unsafe-inline'` blocks the attribute, and hydration does not set it again. The two styles a server would send are set from script in the render after hydration, which no policy blocks: the `display: inline-block` of a `FlareTooltip`'s anchor, and the box of the `<dialog>` of a `FlareModal` that is `visible` from the first render, which the server sends empty and closed. A component that mounts in the browser has its styles from its first render. A `style` prop an app writes itself is rendered as given.

`@flare-engine/ui-fx/dom.css` holds the rules a first paint can show, keyed by the attributes the components carry. It is optional, and under 1 KB:

| Selector | Rule | On |
| --- | --- | --- |
| `[data-flare-tooltip-anchor]` | `display: inline-block` | The anchor of a `FlareTooltip`. Without the sheet it is `inline` until the page has hydrated. |

The policy each web entry runs under is in the [README](../../packages/ui-fx/README.md#content-security-policy).

#### Presence: `FlarePresence` and `usePresence`

`FlarePresence` renders its children. When a child with a `key` is no longer among them, it keeps that child mounted, with the props it last had, until the child is released:

- The removed child, when it is a Flare component, plays its `exit` and releases itself: when a live exit ends, or at the handoff of a snapshot exit, while its overlay still plays. With no `exit` it releases at once.
- A Flare component hides the presence it reads from everything it renders. Flare components inside the child therefore do not exit when the child is removed: they play no `exit` of their own, do not release the child, and unmount with it. To let an inner element finish an exit of its own, give it a `FlarePresence` of its own.
- When the child is not a Flare component, the first Flare component on each branch below it reads the presence instead. If there are several, the first of them to release unmounts the whole child.
- `usePresence()` gives any other component the same contract: `isPresent` turns `false` once the nearest `FlarePresence` has lost the child, and `release()` then lets it unmount. `release()` does nothing while the child is present. Outside a `FlarePresence`, and inside a Flare component that is below one, `isPresent` is always `true` and `release` does nothing.
- A removed child is kept only while something below it reads the presence: a Flare component, or a component that calls `usePresence`. A child with no such reader mounted when it is removed unmounts at once, as nothing could release it. A kept child whose last reader unmounts is released then.
- A key that comes back before the release keeps its mounted instance; one that comes back after is mounted anew. A removed child stays after the nearest earlier child that is still rendered. Unmounting the `FlarePresence` unmounts the children it was keeping.
- Only the direct children of a `FlarePresence` are tracked, so the condition has to be among them, and each child needs a `key`: `<FlarePresence>{open ? <FlareView key="panel" exit={fade()} /> : null}</FlarePresence>`. A removed element that had no `key` unmounts at once and plays no `exit`, whatever is below it; in development, the first such removal logs one warning that names the missing `key`. An element without a `key` that is never removed renders as usual and warns of nothing.

A Flare list row, a `FlareModal`, a toast and a tooltip bubble are given a presence by the component that renders them and need no `FlarePresence`. Each is a Flare component, so the same rule holds for its content: a Flare component inside a row stays until the row's own `exit` has released it, and plays no `exit` of its own.

#### Imperative effects: `useFlareFx`

| Method | Description |
| --- | --- |
| `play(p)` | Play a preset on the element in the exit direction. Resolves with whether it ran to its end; `false` at once when the ref is on no mounted Flare component, or the element is exiting. It is not an exit: the element stays mounted, and a snapshot preset leaves it hidden. A `play()` uses the last press point on the element. |
| `prepare()` | Measure and capture now, for the next snapshot effect. Resolves with whether a capture is held. |
| `swap(update, preset)` | Animate a change of the element's content. `update` makes the change and is called exactly once. A live preset plays as an exit, then `update`, then, once React has committed, as an enter; a `flip` enters from the opposite angle, so the turn goes on one way. A snapshot preset draws a capture of the old content over the element, which stays visible underneath, calls `update` after the overlay's first frame, and plays as an exit over the new content. A timeline swaps as a live preset does, a snapshot step in it as its live fallback. A swap asked for while another runs waits for it. `update` is called at once, and the swap resolves `false`, when the element cannot be captured, is unmounted or is exiting. The promise rejects, without calling `update`, when the preset names nothing registered. |

#### Lists

`FlareFlatList`, `FlareFlashList`, `FlareLegendList` and DOM `FlareList` share one contract:

- `enter` is played by a row whose key arrives after the first render; `animateInitial` (default `false`) plays it for the first rows too, unless a server rendered them. `stagger` (default 0) is the seconds between the enters of rows mounted in the same commit.
- A row whose key left the data stays in the list while it plays `exit`, and the row renderer is still called for it with the item it last had. Until it is released it counts as a row, so the `index` given to the renderer includes it.
- A live exit releases the row when it ends; a snapshot exit at handoff, while its overlay still plays. A key that comes back before the release keeps its row; one that comes back after is a new row, which enters.
- The rows are rebuilt whenever the data or `keyExtractor` changes identity, so `keyExtractor` should be stable across renders.

| Adapter | Entry | Notes |
| --- | --- | --- |
| `FlareFlatList` | `.` | On native, Reanimated's `Animated.FlatList` with `LinearTransition` as its `itemLayoutAnimation`, which moves the other rows into the gap: single column only, and a `CellRendererComponent` is not passed on. On react-native-web a plain `FlatList`; the gap closes at once. |
| `FlareFlashList<T>(props: FlareFlashListProps<T>)` | `./flash-list` | FlashList v2. `FlareFlashListProps<T> = FlashListProps<T> & { keyExtractor: (item: T, index: number) => string; ref?: Ref<FlashListRef<T>>; enter?; exit?; stagger?; animateInitial? }`. Before every render that gives FlashList a row it did not have, or drops one, it calls `prepareForLayoutAnimationRender()`. It starts no layout animation of its own: the other rows move into a gap at once, when the row that left is released. That release is an update of the list's own, with no callback for it; for rows that slide into the gap use `FlareLegendList` or, on native, a single-column `FlareFlatList`. A row whose cell is recycled while it exits is released then. A recycled cell keeps what `renderItem` rendered mounted, as in a plain FlashList; only the row around it starts over. On native every row is rendered inside one more view, outside the two an FX host adds: `collapsable={false}`, no layout style, touches pass through, and the row fills it. The render that gives a recycled cell a row with an `enter` to play gives that view an opacity of 0, so the row is hidden in the commit that shows its content; the opacity goes once the UI thread has what that commit wrote to the row's driver and one whole frame has ended after that, so about the first two frames of the enter play under the hide. |
| `FlareLegendList<T>(props: FlareLegendListProps<T>)` | `./legend-list` | Legend List v3: the `AnimatedLegendList` of `@legendapp/list/reanimated`. `FlareLegendListProps<T>` is `AnimatedLegendListProps<T>` without `data`, `renderItem`, `children` and `keyExtractor`, plus `data: readonly T[]`, `renderItem: (info: LegendListRenderItemProps<T>) => ReactNode`, `keyExtractor: (item: T, index: number) => string`, `ref?` (the handle of the `AnimatedLegendList`), `enter?`, `exit?`, `stagger?`, `animateInitial?`. It takes `data` and `renderItem`, not `children`. `itemLayoutAnimation` defaults to `LinearTransition`. With `recycleItems`, a container that is given another row starts that row over. The list is given an `extraData` of the adapter's own, which changes when a row starts to exit, when an exiting row is released or comes back, and when the `extraData` prop changes, and Legend List then calls `renderItem` for every row on screen. A new `data` array alone does not change it, nor does a row that arrives; `renderItem` and `overrideItemLayout` are given the `extraData` prop. |

#### Modal, toaster, tooltip

`FlareModalProps`:

| Prop | Default | Description |
| --- | --- | --- |
| `visible: boolean` | — | Whether the modal is asked for. Once it is not, the modal stays until it has exited. |
| `onClose(): void` | — | The user asked to close the modal (Android back, Escape, or on `./dom` a click on the backdrop with `dismissOnBackdrop`) and it has exited. Set `visible` to `false` here: a modal left visible shows again. |
| `enter` | `slide({ from: 'bottom', distance: 24 })` | Played by the content when the modal shows. |
| `exit` | `fade()` | Played by the content before the modal is removed. |
| `backdrop` | `fade({ opacity: 0 })` | Played by the backdrop, forwards when the modal shows and back before it is removed. |
| `backdropOpacity` | `0.6` | How opaque the black backdrop is, 0..1. |
| `'aria-label'?: string` | — | `./dom` only. The name of the `<dialog>`. A modal needs a name: this or `aria-labelledby`. |
| `'aria-labelledby'?: string` | — | `./dom` only. The `id` of the element inside the modal that is its title; set on the `<dialog>`. |
| `'aria-describedby'?: string` | — | `./dom` only. The `id` of the element inside the modal that describes it; set on the `<dialog>`. |
| `className?: string` | — | `./dom` only. The class of the element around `children`, the one that plays `enter` and `exit`. |
| `dismissOnBackdrop?: boolean` | `false` | `./dom` only. Whether a click on the backdrop closes the modal as Escape does: it exits, then `onClose` is called. A click in the content does not close it, nor does one whose press began there. Escape remains the way out by keyboard. |

A modal covers everything outside it. On native it therefore has a `FlareProvider` of its own, with the registry, reduced motion and direction of the one above; on both platforms, under a `FlareFxHost`, it mounts a host of its own for the snapshot presets played inside it and by it. A `FlareToaster` or `FlareTooltip` that should show over a modal is rendered inside it.

On Android the backdrop and the content are rendered, and so the enter starts, once the window of the modal has its final size: React Native lays that window out twice, first without the height of the system bars. The final size is taken to be the one `useWindowDimensions()` answers, within 1 dp. A modal that is not laid out at that size within 200 ms of its mount shows all the same. Once it shows it stays, whatever its size does next. A modal closed during the wait is removed at once with no exit, and `onClose` is called when it was the user who closed it. On iOS, react-native-web and the DOM there is no wait.

`FlareToasterProps`:

| Prop | Default | Description |
| --- | --- | --- |
| `position` | `'bottom'` | `'top' \| 'bottom' \| 'top-left' \| 'top-right' \| 'bottom-left' \| 'bottom-right'`: the edge the stack grows from, and the side it keeps to. |
| `visibleToasts` | `3` | How many toasts show at once. The rest wait in the store. |
| `gap` | `14` | Pixels between neighbouring toasts. |
| `offset` | `16` | Pixels between the stack and the edges it keeps to, inside the safe area (on native, when `react-native-safe-area-context` is installed and its provider is mounted above the toaster). |
| `duration` | `4` | Seconds a toast shows before it is dismissed, unless it has its own. The countdown pauses while a finger is down on the toast (DOM: while the pointer is over it). |
| `enter` | `slide({ from: 'bottom' })` | Played by a toast that has no `enter` of its own. |
| `exit` | `fade()` | Played by a toast that has no `exit` of its own. |
| `store` | the store behind `toast()` | The toasts to render. Two toasters given the same store both render its toasts, each with timers of its own. |

A toast is a `FlareView` (DOM: `FlareDiv`) around its message, with no styling of its own; on native a string or number message is put in a `Text`.

| Toast API | Description |
| --- | --- |
| `ToastStore` | `show(message: ReactNode, o?: ToastOptions): string` adds a toast, or updates the one that already has `o.id`, and returns its id. `dismiss(id?: string): void` removes one toast, or all without an id. `subscribe(cb: () => void): () => void`. `snapshot(): readonly ToastRecord[]` returns the same array until the next change. The store holds no timers and plays nothing. |
| `ToastOptions` | `id?: string`, `duration?: number` (seconds; an infinite duration never dismisses), `enter?: PresetRef`, `exit?: PresetRef`, `queue?: ToastQueueMode`. |
| `ToastQueueMode` | `'standby'` (default: at the end of the queue), `'next'` (right behind the current toast), `'immediate'` (in place of the current toast, which is dismissed), `'reset'` (in place of everything). |
| `ToastRecord` | `{ id: string; message: ReactNode; duration: number \| undefined; enter: PresetRef \| undefined; exit: PresetRef \| undefined }`. Never mutated: an update replaces it. |

`FlareTooltipProps`:

| Prop | Default | Description |
| --- | --- | --- |
| `content: ReactNode` | — | What the bubble shows. |
| `children` | — | What the tooltip is about: the bubble is placed against the box around it. |
| `side` | `'top'` | `'top' \| 'bottom' \| 'left' \| 'right'`. The bubble moves to the opposite side when it overflows less there, and slides along the side to stay in view. |
| `align` | `'center'` | `'start' \| 'center' \| 'end'`. |
| `offset` | `8` | Pixels between the anchor and the bubble. |
| `trigger` | `'auto'` | `TooltipTrigger = 'auto' \| 'press' \| 'long-press' \| 'hover' \| 'focus'`. `'auto'` is hover and focus on the web, and a long press on native. |
| `enter` | `fade()` | Played by the bubble when it opens. |
| `exit` | `fade()` | Played by the bubble when it closes, before it is removed. |
| `openDelay` | `0.4` | Seconds a hover lasts, or a long press is held, before the bubble opens. |
| `closeDelay` | `0.1` | Seconds the bubble stays once the hover or the long press has ended. |

The bubble is placed when it opens and whenever the tooltip renders, not when the anchor scrolls. It keeps its place while the anchor, the viewport, `side`, `align` and `offset` are what the place was computed from and the bubble's width and height are each within one layout pixel of the size it was computed from. Where there is a `document`, Escape closes an open bubble.

#### `./fx` — the snapshot-effect host

Both files export `FlareFxHost`, `FlareFxHostProps`, `captureView`, `CAPTURE_PADDING` (24 layout pixels: how far a capture reaches beyond its element on every side, so a shadow is in the image) and the type `FxImage`. The rest differs by platform.

`FxImage = { width: number; height: number; pixelRatio: number; padding: number; handle: unknown }`: a capture, in image pixels with the padding included; `handle` is the platform's image.

**Native (`react-native` condition):**

| API | Description |
| --- | --- |
| `FlareFxHost(props: FlareFxHostProps)` | Gives the elements below it the runtime that plays the snapshot presets, and draws them on one RN-Skia canvas, an absolute fill above `children` that takes no touches. Mount it inside `FlareProvider`, where it fills the screen. The nearest host plays an element's effects. A capture that cannot be taken is asked for again on each of the next five animation frames, and only then does the element play its live fallback. Props: `children?`, `android?: { surfaceType?: 'TextureView' \| 'SurfaceView'; zOrderOnTop?: boolean }`, passed to the canvas. |
| `captureView(ref: RefObject<unknown>, maxPx: number, padding: number): Promise<FxImage \| null>` | Capture the view behind `ref` with RN-Skia's `makeImageFromView`. Resolves `null` when no capture can be taken; never rejects. `ref` must be a view that is `collapsable={false}` and reaches `padding` beyond the element. A capture longer than `maxPx` image pixels on its longer side is redrawn to that size. |
| `FxCaptureRoot(props: { children?: ReactNode; ref: Ref<ComponentRef<typeof View>>; padding?: number })` | The view a native capture is taken of: larger than its child by `padding` (default `CAPTURE_PADDING`) on every side, with a negative margin of the same size, `collapsable={false}`, letting touches in the padding fall through. The wrappers of `.` render it themselves under a host. |
| `acquireFastDisplayMode(): () => void` | Ask Android for the panel's fastest display mode until the returned function is called. Reference-counted; a release counts once. The host calls it for each run. A no-op on iOS and the web, and in an Android build without the package's Expo module (`expo-module.config.json`, `android/`), where it warns once in development. |
| `createSpritePool(capacity: number): SpritePool` / `SPRITE_POOL_CAPACITY` | The sprites of the host's one `<Atlas>`, shared by every run that draws sprites; a host makes one of `SPRITE_POOL_CAPACITY` (4,096). `SpritePool = { capacity; transforms; rects; colors; claim(count: number): number; free(start: number, count: number): void }`, the three buffers `SharedValue<Float32Array>` of four floats per sprite. When concurrent runs need more sprites than the pool has, the run that does not fit plays its live fallback. |
| `handOff(hidden: { value: number }, onFirstFrame: () => void): void` | A worklet for an effect layer's first frame: hides the target on that UI frame, then calls `onFirstFrame` on the JS thread. |
| `EffectLayerProps` / `NativeRunState` | The props of a layer mounted in the host's canvas for one run (`run: NativeRunState`, `onFirstFrame()`, `onDone(finished)`), and what the layer draws from (the preset, the element's rect, the capture, direction, press point, `progress`, and the shared values that time the run). |

**Web (`browser` and `default` conditions):**

| API | Description |
| --- | --- |
| `FlareFxHost(props: FlareFxHostProps)` | The host under react-native-web and React DOM alike: it draws through CanvasKit on one canvas appended to `document.body`, fixed over the viewport, taking no pointer events. CanvasKit is not loaded, and no WebGL context made, before the first snapshot effect. Props: `children?`, `canvasKit?: CanvasKit` (a loaded full build), `wasmUrl?: string` (where the app serves `canvaskit-wasm/bin/full/canvaskit.wasm`), `zIndex?: number` (the `z-index` of the canvas; 2147483646 without it, one below the toaster's stack and the tooltip's bubble of `./dom`, so the effects draw above page content that has a `z-index`; the host a `FlareModal` mounts under this one gets the same). The canvas carries the attribute `data-flare-fx`. The host draws with `canvasKit`, else a loaded `globalThis.CanvasKit`, else what it loads from `wasmUrl`; with none of the three a snapshot preset plays its live fallback. |
| `setWebRasterizer(r: WebRasterizer \| null): void` | Set what captures an element for a snapshot effect, or `null` for nothing. With nothing set, snapshot presets play their live fallback. |
| `WebRasterizer` | `(el: HTMLElement, pixelRatio: number) => Promise<HTMLCanvasElement \| ImageBitmap \| null>`. It may resolve `null`, throw or reject; a capture treats all three the same way. |
| `modernScreenshotRasterizer(): Promise<WebRasterizer>` | A rasterizer over the optional peer `modern-screenshot`, loaded on the first call. Rejects when the package is not installed. Its captures reach `CAPTURE_PADDING` beyond the element. |
| `captureView(el: HTMLElement, maxPx: number): Promise<FxImage \| null>` | Capture `el` with the rasterizer that was set. Resolves `null` when none is set, the element has no size, the rasterizer failed, or what it drew has no visible pixel (every alpha is 0), so the preset plays its live fallback instead of the overlay taking the element over with nothing to show; never rejects. |

A capture is at most 2,048 image pixels on its longer side on both platforms.

#### `./core` — presets

`FlarePreset = (LivePreset | SnapshotPreset) & PresetCommon`. `PresetCommon` is the fields every preset accepts: the timing (`duration?`, `easing?`, `spring?`, `delay?`, from `TimingInput`), `reduceMotion?: 'system' | 'always' | 'never'` and `fallback?: LivePreset`. A spring sets its own duration, so combining it with `duration` or `easing` throws.

| Factory | Returns | Defaults and notes |
| --- | --- | --- |
| `fade(opts?)` | `FadePreset` | `opacity 0` (the away opacity), `duration 0.25`. |
| `slide(opts?)` | `SlidePreset` | `from 'bottom'`, `distance 48`, `duration 0.35`, `easing 'easeOutCubic'`, `path null`. `from` is an `Edge` (`'left' \| 'right' \| 'top' \| 'bottom' \| 'start' \| 'end'`), `{ angle, distance }` or `{ x, y }`. With a `path` (`PathSpec`) the point `alignOrigin` (default `{ x: 0.5, y: 0.5 }`) travels the stretch `start`..`end` (default 0..1) of it, and `from` and `distance` are ignored; `autoRotate` (`boolean \| number`, default `false`) turns the element along the tangent, within ±`rotationLimit` (default 180). |
| `press(opts?)` | `PressPreset` | `scale 0.96`, `opacity 1`, `brightness 1`, `duration 0.12`. |
| `emerge(opts?)` | `EmergePreset` | `variant 'live'`, `angle 135`, `softness 0.4`, `falloff 'smoothstep'` (`'linear' \| 'smoothstep' \| 'exp'`), `distance 12`, `shadow { color: '#000', opacity: 0.6, lag: 0.3, blur: 8, length: 0 }`, `sheen null` (`{ width, intensity, color, delay }`), `duration 0.45`. Overloads type the result as live or snapshot by `variant`. The live variant has no angled shadow edge on native. |
| `flip(opts?)` | `FlipPreset` | `axis 'y'` (`'x' \| 'y'`), `angle 90` (−180..180), `perspective 800` (at least 100), `origin 'center'`, `fadeAtEdge true`, `duration 0.45`, `easing 'easeOutCubic'`. |
| `shatter(opts?)` | `ShatterPreset` | 40 `'radial-glass'` shards around the press point, one radial force of 900 px/s, gravity 1800 downward, lifetime 0.9, `reverse 'home'`, `maxFragments 300`. Takes `FragmentPresetOptions`: `duration`, `easing` and `spring` each throw, since the run length comes from `release` and `life`. |
| `disintegrate(opts?)` | `DisintegratePreset` | `shatter` with grain-sized pieces: `pattern 'cells'` at `cell 4` px, released by a 0.5 s sweep travelling at 90°, `maxFragments 1000`. `maxFragments` accepts up to 3000; a `cell` or a `count` asking for more than 1,000 pieces needs a higher `maxFragments` too, or the cell grows and the count is lowered to it. |
| `dust(opts?)` | `DustPreset` | `sweepAngle 90`, `noiseScale 24`, `noiseAmount 0.6`, `softness 0.15`, `edgeWidth 0.04`, `edgeColor '#ffffff'`, `spread 48`, `grainsAtFront 0`, `seed 1`, `duration 1.2`. |
| `iris(opts?)` | `IrisPreset` | `origin 'press'`, `shape 'circle'` (`'circle' \| 'rounded-rect' \| 'diamond'`), `feather 2`, `ring null` (`{ width, color }`), `duration 0.5`, `easing 'easeInOutCubic'`. An enter opens the shape, an exit closes it; in a swap the shape is a hole that opens in the old content. |

A fragment preset (`shatter`, `disintegrate`) is `{ fragment: FragmentSpec; forces: readonly ForceSpec[]; release: ReleaseSpec; physics: PhysicsSpec; life: LifeSpec; reverse: FragmentReverse; maxFragments: number }`:

| Type | Fields |
| --- | --- |
| `FragmentSpec` | `pattern: 'grid' \| 'jittered-grid' \| 'triangles' \| 'radial-glass' \| 'cells'`, `count` (2..300, or 2..3000 for `disintegrate`), `cell` (1..8 px), `distribution`, `focus: OriginSpec`, `deviation`, `jitter`, `anisotropy: { x, y }`, `gap`, `rotation`, `seed`, `subdivide: { depth, chance, select } \| null`. `generateFracture` does not read `distribution`, `deviation`, `anisotropy`, `rotation` or `subdivide`. |
| `ForceSpec` | `kind: 'radial' \| 'directional' \| 'vortex' \| 'implode'`, `origin: OriginSpec`, `radius` (element diagonals), `strength` (px/s; negative pulls), `falloff: 'none' \| 'linear' \| 'inverse-square' \| 'smoothstep'`, `angle`, `spread`. At most two forces. |
| `ReleaseSpec` | `order: 'radial' \| 'sweep' \| 'random'`, `duration` (the time the release front takes to cross the element), `softness`, `timingRandomness`, `angle`. |
| `PhysicsSpec` | `gravity`, `gravityAngle`, `drag`, `angularDrag`, `spin`, `randomness`, `massVariance`, `depth`, `collide: 'none' \| 'floor' \| 'bounds'`. |
| `LifeSpec` | `opacity: [number, number]` and `scale: [number, number]` (at birth, at death), `lifetime`, `lifetimeVariance`, `fadeStart` (a fraction of the lifetime). |
| `FragmentReverse` | `'rewind' \| 'home' \| 'spring-home'`: how a fragment preset plays as an enter. |

| Preset helper | Description |
| --- | --- |
| `isSnapshotPreset(p): p is SnapshotPreset` | Whether a preset animates a capture rather than the element. |
| `liveFallbackOf(p: FlarePreset): LivePreset` | What stands in for `p` under reduced motion or without a snapshot runtime: its own `fallback`; else a `fade` stands in for itself, a `press` holds the same pose with `duration 0`, and every other preset becomes `fade({ opacity: 0, duration: 0.15 })`. |
| `presetDuration(p: FlarePreset): number` | Seconds from trigger to rest, delay included. A spring lasts its settle time; a fragment preset lasts `release.duration + life.lifetime × (1 + life.lifetimeVariance)`. |
| Option types | `PresetOptions<P> = DeepPartial<Omit<P, 'kind'>> & PresetCommon`; `FragmentPresetOptions<P>` is the same without `duration`, `easing` and `spring`. `DeepPartial<T>` makes plain nested objects optional key by key (merged over the defaults) and a list a list of partial elements, and leaves anything typed as a union or a tuple whole; `IsUnion<T>` is the helper it uses. |
| Preset types | `FadePreset`, `SlidePreset`, `PressPreset`, `EmergePreset`, `FlipPreset`, `ShatterPreset`, `DisintegratePreset`, `DustPreset`, `IrisPreset`, `LivePreset`, `SnapshotPreset`, `FlarePreset`, `PresetCommon`, `PathSpec` (`{ cubic: readonly number[] } \| { points: readonly number[]; curviness?: number } \| { svg: string }`, in element pixels). |

**Custom presets:**

| API | Description |
| --- | --- |
| `defineLivePreset<P>(name: string, def: LivePresetDefinition<P>): (opts?: Partial<P> & PresetCommon) => CustomLivePreset & PresetCommon` | Define a live preset the engine does not ship; returns its factory. `LivePresetDefinition<P> = { defaults: P; duration(params: P): number; pack(params: P, out: Float32Array): Float32Array; pose(t: number, direction: 1 \| -1, w: number, h: number, params: Float32Array, out: LivePose): void }`. `pack` writes at most 16 floats. `pose` has to be a worklet that reads only its arguments and allocates nothing: on native it runs on the UI thread every frame; on the web it is sampled 60 times per second of the run into keyframes. `out` arrives at rest. Parameters must not use the names of the common fields. |
| `shaderEffect(o: { sksl: string; uniforms?: Record<string, number \| readonly number[]>; spread?: number } & PresetCommon): CustomShaderPreset & PresetCommon` | A snapshot preset drawn by `sksl`. Defaults: no extra uniforms, `spread 0`, `duration 0.6`. The SkSL has to declare `uniform shader image; uniform float u_progress; uniform float2 u_size;`, all written by the engine: `u_progress` is 0 with the element whole and 1 with it gone. Every other uniform takes its value from `uniforms` by name and has to be of a float type. The SkSL is compiled on the first run and kept by its text; when it does not compile or breaks the contract, that run and every later one play the live fallback. |
| `CustomLivePreset` / `CustomShaderPreset` | `{ kind: 'custom-live'; name; def; params: Float32Array }` and `{ kind: 'custom-shader'; sksl; uniforms; spread }`. |

**Timelines and the registry:**

| API | Description |
| --- | --- |
| `sequence(...items): FlareTimeline` | Items one after another: each starts when the one before it ends. An item is a `FlarePreset` or a `FlareTimeline`. |
| `parallel(...items): FlareTimeline` | Items that all start together. |
| `stagger(step: number, ...items): FlareTimeline` | Items that start `step` seconds apart. |
| `delay(seconds: number): FlareTimeline` | An empty stretch, for spacing the items of a `sequence`. |
| `FlareTimeline` / `TimelineEntry<P = FlarePreset>` | `{ kind: 'timeline'; entries: readonly TimelineEntry[]; duration: number }` and `{ start: number; preset: P }`. Nested timelines are flattened. A timeline takes one snapshot step at most, and nothing may start after it: either throws a `RangeError` when the timeline is built. |
| `snapshotEntry(tl)` / `liveEntries(tl)` | The timeline's snapshot entry or `null`, and the live entries that start before it (all of them when there is none). |
| `createPresetRegistry(): PresetRegistry` | A name → preset or timeline table. `register(name: string, p: FlarePreset \| FlareTimeline): void` replaces anything already there; `resolve(ref: PresetRef): FlarePreset \| FlareTimeline` returns a preset or timeline as it is and throws a `RangeError` for an unknown name. |
| `PresetRef` | `FlarePreset \| FlareTimeline \| string`. |

#### `./core` — the maths

Headless building blocks the runtimes are made of. An app needs them only to build its own driver or effect. The `…Into` functions write into a caller-owned `out` and allocate nothing.

| Area | API |
| --- | --- |
| Conventions | `directionInto(angleDeg: number, out: Vec2Out): Vec2Out` (a worklet), `resolveOriginInto(o: OriginSpec, w: number, h: number, press: Vec2Out \| null, out: Vec2Out): Vec2Out`, `resolveEdge(e: Edge, rtl: boolean): 'left' \| 'right' \| 'top' \| 'bottom'`. Types `Vec2Out` (`{ x: number; y: number }`), `OriginSpec`, `Edge`. |
| Timing | `compileTiming(t: TimingInput, defaultDuration: number, samplesPerSecond = 120): TimingTable`, `timingAt(samples: Float32Array, delay: number, duration: number, t: number): number` (a worklet), `timingToCssLinear(table: TimingTable, maxPoints = 64): string`, `resolveSpring(s: SpringSpec): ResolvedSpring`, `springStepAt(omega0: number, zeta: number, t: number): number` (a worklet), `springSettleTime(s: ResolvedSpring, epsilon = 1e-3): number`. Types `TimingInput` (`{ duration?; easing?; spring?; delay? }`), `TimingTable` (`{ delay; duration; samples: Float32Array }`), `EasingName` (the Penner easings of `@flare-engine/math`, by name), `EasingSpec` (`EasingName \| { cubicBezier: readonly [number, number, number, number] }`), `SpringSpec` (`{ duration: number; bounce?: number } \| { stiffness: number; damping: number; mass?: number }`), `ResolvedSpring` (`{ omega0; zeta }`). |
| Live poses | `compileLive(input: LivePreset \| readonly { start: number; preset: LivePreset }[], widthPx: number, heightPx: number, rtl: boolean): CompiledLive`, `livePoseAtInto(c: CompiledLive, t: number, direction: 1 \| -1, pressT: number, out: LivePose): LivePose` (a worklet), `sampleLivePosesInto(c: CompiledLive, direction: 1 \| -1, fps: number, out: Float32Array): number` (rows of `LIVE_POSE_STRIDE`, 11, numbers in `LivePose` field order; returns the row count). Types `LivePose` (`tx`, `ty`, `rotationDeg`, `rotateXDeg`, `rotateYDeg`, `perspective`, `scale`, `opacity`, `brightness`, `shadowEdge`, `shadowOpacity`), `CompiledLive`, `CompiledCustomPose`, `LiveShadow`. |
| Paths | `buildArcTable(p: PathSpec, samplesPerSeg = 32): ArcTable`, `pathPoseAtInto(tbl: ArcTable, distance: number, out: PathPose): PathPose` (a worklet), `parseSvgPath(d: string): number[]` (cubic segments of 8 numbers; reads `M`, `L`, `H`, `V`, `C`, `Q`, `Z`, absolute and relative, and throws a `RangeError` for anything else, `S`, `T` and `A` included). Types `ArcTable`, `PathPose` (`{ x; y; angleDeg }`). |
| Fracture | `generateFracture(spec: FragmentSpec, widthPx: number, heightPx: number, cache?: FractureCache): FractureMesh`, `createFractureCache(capacity = 32): FractureCache`, `cellGridFor(widthPx: number, heightPx: number, cell: number, maxFragments: number): { cols: number; rows: number; cell: number }`, `clipPolygonToUnitInto(src: Float32Array, n: number, out: Float32Array): number`, `packShardsInto(mesh: FractureMesh, widthPx: number, heightPx: number, padding = 2, maxAtlas = 2048, out: ShardPacking): ShardPacking`. Types `FractureMesh`, `FractureCache`, `ShardPacking`. A mesh that came from a cache is shared: read it, never write to it. |
| Fragment motion | `initFragmentsInto(mesh: FractureMesh, p: ShatterPreset \| DisintegratePreset, widthPx: number, heightPx: number, press: Vec2Out \| null, out: Float32Array): number`, `packPhysicsInto(p: ShatterPreset \| DisintegratePreset, out: Float32Array): Float32Array`, `fragmentPoseInto(state: Float32Array, i: number, t: number, phys: Float32Array, out: FragmentPose): FragmentPose` (a worklet; closed form, so any `t` in any order), `fragmentStateLength(count: number, collide: PhysicsSpec['collide']): number`, `initCollisionInto(collide: 'floor' \| 'bounds', count: number, widthPx: number, heightPx: number, state: Float32Array, phys: Float32Array, spacing = 16): void`. Type `FragmentPose` (`{ x; y; rotation; scale; alpha }`, rotation in radians). |
| Fragment buffer layout | The state buffer holds `FRAG_STRIDE` (12) floats per piece, at the offsets `HX`, `HY`, `VX`, `VY`, `A0`, `OMEGA`, `DELAY`, `LIFE`, `MASS`, `VZ`, `SRC`, `CX`. The physics block holds `PHYS_LEN` (16) floats, at `GX`, `GY`, `DRAG`, `ADRAG`, `DEPTH`, `OP0`, `OP1`, `SC0`, `SC1`, `FADE_START`, `REVERSE_MODE`, `OMEGA0`, `ZETA`, `TOTAL`, `COLLIDE`, `SIM`. A colliding run appends a collision block: `SIM_HEADER` (4) floats of walls, then `SIM_STRIDE` (7) per piece at `SIM_X`, `SIM_Y`, `SIM_VX`, `SIM_VY`, `SIM_ROTATION`, `SIM_OMEGA`, `SIM_STEPS`. That is `fragmentStateLength` floats. `initCollisionInto` turns any floats after them into checkpoints, which `fragmentPoseInto` writes and steps on from when asked for an earlier `t`: one float holding the steps between two checkpoints, then for each piece one float and 6 per checkpoint, a checkpoint each `spacing` steps of 1/120 s (16 unless given). With `k` checkpoints per piece that is `1 + count × (1 + 6k)` more floats. A wrapper's run keeps at most 64 per piece: a longest life over 1,039 steps (8.66 s) spaces them `floor(steps / 65) + 1` steps apart instead of 16, 111 for a life of 60 s, and an earlier `t` costs fewer steps per piece than the spacing; a buffer of exactly `fragmentStateLength` floats has none and steps an earlier `t` from the piece's release. |
| Shaders | `DUST_SKSL`, `EMERGE_SKSL`, `IRIS_SKSL`: the SkSL of the three built-in shader effects. For each: the uniform names in declaration order (`DUST_UNIFORMS`, `EMERGE_UNIFORMS`, `IRIS_UNIFORMS`), the floats each uniform takes (`DUST_UNIFORM_SIZES`, `EMERGE_UNIFORM_SIZES`, `IRIS_UNIFORM_SIZES`) and the length of the packed block (`DUST_UNIFORM_FLOATS` 15, `EMERGE_UNIFORM_FLOATS` 24, `IRIS_UNIFORM_FLOATS` 12). `packDustUniformsInto(p: DustPreset, progress: number, w: number, h: number, out: Float32Array): Float32Array`, `packEmergeUniformsInto(p: EmergePreset, progress: number, w: number, h: number, out: Float32Array): Float32Array`, `packIrisUniformsInto(p: IrisPreset, progress: number, w: number, h: number, pad: number, press: Vec2Out \| null, hole: boolean, out: Float32Array): Float32Array`. `EMERGE_SHADOW_TAPS` (24) bounds the long shadow's loop. |
| Placement | `placeFloatingInto(anchor: RectLike, floatingW: number, floatingH: number, viewport: RectLike, o: PlacementOptions, out: Placement): Placement`. Types `RectLike` (`{ x; y; width; height }`), `PlacementOptions` (`side`, `align`, `offset`, `padding`, `flip`, `shift`, `arrow`), `Placement` (`{ x; y; side; arrowOffset }`). |
| Toast layout | `layoutToastStackInto(heights: Float32Array, count: number, viewport: RectLike, o: ToastStackOptions, out: Float32Array): number` writes the y of each of the first `count` toasts and returns how many are visible. Type `ToastStackOptions` (`{ position; gap; offset; visible }`). |
| PRNG | `createStream(seed: number, concern: 'sites' \| 'velocity' \| 'timing' \| 'noise'): PrngStream`, `nextUnit(st: PrngStream): number` (the next draw in [0, 1), mulberry32). Type `PrngStream` (`{ s: number }`). |

**Implementation notes:**

- Optional peers, by platform and entry, are listed with their ranges in the package README; `package.json` is the source of truth. `react >=19.0.0` is the only required peer.
- The `.` entry imports no Skia, so a native app that plays live presets only does not need it. On the web, CanvasKit is loaded on the first snapshot effect, not when the host mounts.
- On native, a live preset is an animated style computed on the UI thread, and a snapshot effect is drawn by frame worklets. On the web, a live preset is sampled into Web Animations keyframes when it starts.
- The development warnings (no host above a snapshot preset, no web rasterizer, a failing rasterizer, a failing `shaderEffect`, a full sprite pool, a missing display-mode module) each fire once, the `shaderEffect` one once per SkSL text, and everywhere but where `process.env.NODE_ENV` is `'production'`. A runtime with no `process` global, such as a browser page whose bundler defines none, counts as development and shows them.
- Verified platforms are recorded in the package README's support matrix, with the date and build of the run. Nothing there is claimed for a platform that was not run.

### `@flare-engine/engine`

`createGame(config) → GameInstance` — pure factory. Constructs `World`, `Camera2D`, `Renderer`, `SpriteBatch`, `InputManager`, `AudioManager`, `AssetManager`, `SceneManager`, `GameLoop` and returns them with `start()` / `stop()`. Does **not** own the render loop or Skia canvas lifecycle — those belong to `@flare-engine/react`.

Two entry points:

- **`.` (default barrel)** — curated re-exports of the 14 headless packages + `@flare-engine/dynamics` + `@flare-engine/postfx` + a curated subset of `@flare-engine/react`. Pulls React Native into scope; intended for RN + Web full-stack consumers. Barrel collisions resolved by aliasing: `CompiledShader` from postfx → `PostFxCompiledShader`; `SkImageLike` from postfx → `PostFxSkImageLike`; `GameConfig` from react → `GameViewConfig` (engine's own `createGame` `GameConfig` keeps the name); `World` from dynamics → `DynamicsWorld` and `Body` from dynamics → `DynamicsBody` (the ECS `World` keeps the name). `step` is not aliased: in the default barrel it is dynamics' `step(world, dt)`; the easing `step(t)` is imported from `@flare-engine/math` or `@flare-engine/engine/headless`. `dynamics` is **not** in the `./headless` subset.
- **`./headless`** — RN-free subset: the 14 headless packages (`math`, `events`, `core`, `ecs`, `render`, `input`, `physics`, `audio`, `assets`, `scene`, `animation`, `particles`, `tilemap`, `debug`) plus `createGame`/`GameConfig`/`GameInstance` and tier2-wiring. No `@flare-engine/react`, no `@flare-engine/postfx`. It imports no React Native at runtime, but installing `@flare-engine/engine` still installs React Native, Skia, Reanimated and Worklets: they are its required peers, and its `@flare-engine/react` dependency requires them too. A web or Node project without React Native installs the leaf packages instead, which declare no required React Native peer (the engine README's "Web and Node without React Native", #505). `import { World, GameLoop, createGame } from '@flare-engine/engine/headless'`

Tier-2 wiring API: `createTier2Wiring(options)` glues optional `AchievementsProvider` / `LeaderboardsProvider` / `AnalyticsProvider` instances to a Tier2 event source via declarative `Tier2Rule[]` rules — `AchievementRule`, `AnalyticsRule`, `LeaderboardRule`. Used by games to record events without each scene knowing which providers are active.

---

## Layer 2.5: Persistence (OSS-launch addition)

### `@flare-engine/storage`

Typed, versioned key/value persistence for save games and app settings. Pluggable adapters (MMKV on native, IndexedDB on web, in-memory for tests).

| API                                   | Description                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `StorageAdapter`                      | Async interface: `get(key) → string \| null`, `set(key, value)`, `delete(key)`, `keys() → string[]`, `clear()`. All values are strings — callers serialize to JSON. |
| `createMemoryAdapter()`               | In-memory adapter. Lost on process exit. Use for tests, SSR, reduced-persistence modes.                                                                             |
| `createMmkvAdapter(mmkv)`             | Wraps a `react-native-mmkv` `MMKV` instance supplied by the caller. Sync under the hood; promises resolve immediately. `MMKVLike` interface keeps the package free of a hard peer dep at typecheck time. |
| `createIndexedDbAdapter(dbName?, storeName?)` | Wraps `globalThis.indexedDB`. Lazily opens the database on first use; connection is kept open for the adapter's lifetime. A failed open is not cached; the next call retries. |
| `s`                                   | Tiny Zod-ish runtime schema: `s.string()`, `s.number()`, `s.boolean()`, `s.literal(v)`, `s.optional(inner)`, `s.array(item)`, `s.object(shape)`, `s.union(...)`. Each returns `Schema<T>` with `parse(u)` (throws) and `safeParse(u)` (`{ ok, value } \| { ok: false, error }`). `Infer<S>` extracts `T`. |
| `Migration`                           | `{ version: number; migrate: (old: unknown) => unknown }`. Forward-only; each step lifts data from `version - 1` to `version`.                                      |
| `runMigrations(data, from, to, migrations)` | Applies every step whose version is in `(from, to]`, in ascending version order. Throws on backward / duplicate / non-integer versions, on a gap between two listed steps, and on a step above `to`. A version with no step below the lowest or above the highest listed step is a bump that changes nothing and does not throw: `runMigrations(d, 1, 3, [{ version: 3, … }])` runs the v3 step on v1-shaped data, and `runMigrations(d, 1, 3, [])` returns `d` unchanged. |
| `MigrationStep`                       | `{ from: number; to: number; migrate: (old: unknown) => unknown }`. Linear-step variant used by `defineMigrationChain`.                                             |
| `defineMigrationChain(steps)`         | Convenience wrapper: takes a contiguous array of `MigrationStep` (each `to === next.from`) and produces a `Migration[]` consumable by `runMigrations`. Throws on gaps. See [docs/recipes/save-migrations.md](../recipes/save-migrations.md). |
| `createStorage({ adapter, schema, version, migrations?, parseHeader? })` | Returns a `Storage<T, H = unknown>` with: low-level `get/set/delete`, `saveSlot(name, data, header?)` (the optional JSON-serialisable `header: H` is stored beside `data`; one `JSON.stringify` rejects fails the save before anything is written; a save without a header drops the slot's previous header), `loadSlot(name) → T \| null` (runs migrations then schema, ignores the header; **throws** on a malformed envelope or a migration failure, e.g. a stored version newer than `version` — see `createDocumentStore.load` for the deliberately different `DocumentStore` behavior), `deleteSlot(name)`, `listSlots() → string[]`, `listSlotHeaders() → SlotHeader<H>[]` (one entry per slot in `listSlots` order, from the envelope alone — no migration, no schema, though each slot's full string is still read and JSON-parsed; a slot that cannot be read or is not a valid envelope lists as `{ version: null, header: null }`, a header-less one as `header: null`, and a bad slot never fails the others; rejects only when `adapter.keys()` does; headers are not migrated), `exportJSON()`, `importJSON(json)` (clears existing keys first). `parseHeader: Sanitizer<H>` is an optional lenient parser, like `createDocumentStore`'s `parse`, run on each stored header in `listSlotHeaders` only (`saveSlot` stores the header as given); it infers `H` and repairs stale header shapes, and a throw lists that slot's header as `null`. Slots are stored under `slot:<name>`; version envelope is `{ version, data }`, plus `header` when one was saved. |
| `SlotHeader<H>`                       | `{ name: string; version: number \| null; header: H \| null }`. One entry of `Storage.listSlotHeaders`.                                                                 |
| `createDocumentStore({ adapter, key, version, migrations?, parse, onFirstRun? })` | Single-document versioned store. Inverse of `createStorage`'s N-slot model: one in-memory doc under a caller-supplied `key`. `parse(raw) → T` is the caller-supplied lenient parser (expected to handle `undefined` on first run; must not throw). `onFirstRun(doc) → T` is called on first run (absent key) or a fallback below — return value is saved and returned by `load()`. `load() → Promise<T>` never throws except when the adapter's read fails: then it rejects with the adapter's error and caches nothing (`get()` still throws, and `load()` can be called again), so the game decides whether to retry, warn, or play without saving. Otherwise it migrates the stored data forward then calls `parse`. On unparseable JSON or a non-envelope shape, it falls back to `parse(undefined)` → `onFirstRun` **and persists that fallback**, same as first run; if that write fails, on first run or here, it returns the fallback unpersisted. On a migration failure (the stored version is newer than `version`, or a migration throws), it returns the same fallback for that call only **without persisting** — the stored document is left untouched so a build that can read it recovers the original data. That holds for `load()` only: the fallback is cached, so a later `save()` replaces the stored, newer document. This is a deliberate divergence from `createStorage.loadSlot`, which throws in the equivalent case; the two stores are not unified here. `get() → T` throws if `load()` has not been called. `save(doc) → Promise<void>`. `exportJSON() → string` (same `{ version, data }` envelope as `createStorage`). `importJSON(json) → Promise<T>` always persists its result, including a fallback — unlike `load()`, the caller supplied this payload directly. |
| `san` | Lenient sanitizer namespace. Combinators: `san.string(fallback)` — returns input if string, else fallback; `san.number(fallback)` — returns input if finite number, else fallback; `san.boolean(fallback)`; `san.literal(options, fallback)` — returns input if member of options, else fallback; `san.object(shape)` — applies each field sanitizer independently, drops unknown keys, returns all-defaults for non-object input; `san.array(item)` — transforms every element via item, returns `[]` for non-array; `san.arrayOf(guard)` — drops elements failing the type guard, returns `[]` for non-array; `san.clamped(fallback, min, max)` — returns fallback for non-finite input, else clamps; `san.pipe(sanitizer, transform)` — chains a sanitizer with a post-process transform. All combinators return a `Sanitizer<T> = (input: unknown) => T`. Never throw. |
| `Sanitizer<T>` | Type: `(input: unknown) => T`. A lenient parser that always returns `T`. |

**Implementation notes:**

- All adapter ops are async so the same API works against sync (MMKV) and async (IndexedDB) backends.
- `createMmkvAdapter` takes the MMKV instance as an argument — the package does not import `react-native-mmkv` itself, keeping it bun-testable and avoiding a native peer dep at the `@flare-engine/storage` layer.
- The schema validator covers primitives + object/array/optional/literal/union. Full Zod parity (refinements, transforms, effects) is out of scope; save data is simple enough.
- `createDocumentStore.parse` is intentionally not a `Schema<T>` — it is caller-owned lenient parsing (no throw contract), pairing with `san.*` combinators. `createStorage` uses `Schema<T>` (strict-throw path).
- `san.*` is the field-drop / lenient-fallback counterpart to `s.*`. Use `s.*` when the doc must be valid or rejected; use `san.*` when migrating real persisted data that may be partial or stale.

---

### `@flare-engine/errors`

React error boundary + structured crash payloads for the OSS launch reliability substrate.

| API                                                       | Description                                                                                                                                                                   |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CrashPayload`                                            | `{ message, name, stack: string \| null, timestamp, context: Record<string, unknown> }`. Stable, JSON-safe shape for transports and bug reporters (`stack`/`context` are always present — `stack` is `null` when unavailable, `context` defaults to `{}`).                          |
| `createCrashPayload(err, context?)`                       | Normalizes any thrown value (`Error`, string, unknown) into a `CrashPayload`. Merges the optional `context` record for scene/level/user metadata.                             |
| `CrashTransport`                                          | `{ report(payload): void \| Promise<void>; close?(): Promise<void> }`. Pluggable sink — Sentry, console, HTTP, etc. `close` is optional: tears the sink down (e.g. on consent revocation), is idempotent, and `report()` after it sends nothing. `createNoopTransport` / `createConsoleTransport` leave it undefined. |
| `createNoopTransport()` / `createConsoleTransport()`      | Built-in transports for dev and tests (neither takes arguments).                                                                                                              |
| `createSentryTransport({ dsn?, environment?, release?, sampleRate?, enabled?, integrations? })` | Lazy-loaded `@sentry/react-native` transport. Returns noop (no `close`) if `dsn` is missing or `enabled === false`. Imports the SDK on first capture; degrades to noop on import failure. Inits the SDK with its own capture off — an `integrations` allowlist keeps only event processors (`RewriteFrames`, `Release`, `DebugMeta`, `SdkInfo`, `Dedupe`, `InboundFilters`, `NativeLinkedErrors`, `EventOrigin`) and automatic session tracking, native crash handling, app-hang/watchdog tracking and client reports are `false` — so Sentry sends only what `report()` hands it ([ADR-0008](adr-0008-sentry-transport-auto-capture-off.md); the Android 11+ ANR residual is recorded there). `integrations?: (kept, defaults) => SentryIntegrationLike[]` opts integrations back in: `kept` is the allowlist applied to `defaults`, the SDK's own list, and the return is what `init` receives; without it `init` receives `kept`; a throwing hook is logged and `kept` is used. `SentryIntegrationLike` is `{ name: string }` — structural, so no SDK type is exported. Returning `defaults` or any capture integration re-enables Sentry's own global handlers outside any consent check. `close()`: awaits the SDK's `close()` once if the module was loaded, logs a throw or rejection, then `report()` sends nothing; a second `close()` returns the first promise; a `close()` during the first pending import stops `init` from running. `@sentry/react-native` is an **optional peer dependency** — never bundled. |
| `composeTransports(...transports)`                        | Fan-out helper. Returns a `CrashTransport` whose `report` calls every child sequentially; per-child failure is caught + logged but never aborts the chain. Its `close()` awaits each child's `close?.()` in order, skipping children without one; a child that throws or rejects is caught + logged and the rest still close. Empty input → valid noop transport. |
| `ErrorBoundary`                                           | React class component. Props: `fallback: (payload: CrashPayload, reset: () => void) => ReactNode`, `onError?(error: unknown, payload: CrashPayload)`, `transport?: CrashTransport`, `context?: Record<string, unknown>`. Catches render-time errors, calls `transport?.report(payload)`, renders fallback with a `reset()` that clears state. |
| `installGlobalErrorCapture(target, options?)`             | Routes uncaught errors and unhandled rejections into a `CrashTransport` — the crashes `ErrorBoundary` cannot see (update loop, async, asset load). `target: GlobalErrorTarget` is structural (`addEventListener?` / `removeEventListener?` for web `error` + `unhandledrejection`, `ErrorUtils?` for React Native), so `globalThis` covers both platforms and a test passes a fake. `options: { transport?, bufferSize? = 20, context? }`. Returns `GlobalCaptureHandle { uninstall(), setTransport(t), buffered }`. |
| `createClientTransport(client)`                           | Transport over an injected browser error client — `client: ErrorClientLike { captureException(error, hint?) }`. The web counterpart to `createSentryTransport`, which is native-only. Rebuilds the payload into an `Error` (preserving `name` and the original `stack`) because such clients group by it, and passes `{ extra: context }` as the hint. |

**Implementation notes:**

- React is a **peer dependency** — the package declares `react >= 19`; it is never bundled (peer deps are externalized by the `tsdown` build).
- Component is a class (required for `componentDidCatch` / `getDerivedStateFromError`). All other exports are plain functions.
- Tests instantiate the class directly and stub `setState`; no DOM/JSDOM required.
- `installGlobalErrorCapture` **chains** the previous React Native `ErrorUtils` handler rather than replacing it — that handler shows the dev red box and terminates the process on a fatal, so replacing it would turn a visible crash into a silent one. `uninstall()` restores it.
- The pre-transport buffer exists because a reporter is usually initialised *after* boot, and boot is when the interesting crashes happen. It is bounded so a crash loop cannot grow memory: once it holds `bufferSize` errors it keeps them and drops each new one, so the error that started a boot loop survives. `setTransport` drains it in arrival order; `bufferSize: 0` disables it.
- Handlers never rethrow: a transport that throws is caught and logged, because the handler runs inside the platform's own crash path and throwing there would replace the real error with ours.

---

### `@flare-engine/testing`

Deterministic test helpers for ECS games. A dev-time package by default — not bundled into apps unless an app opts in for the runtime use of `createBenchSession` noted below.

| API                                                  | Description                                                                                                                                                                                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createFakeClock()`                                  | Deterministic `requestFrame` / `cancelFrame` replacement. `advance(seconds)` advances time by **seconds** and fires every pending callback once (throws on negative input). `reset()` clears queued frames and elapsed time.                                    |
| `createTestWorld(opts?)`                             | Wires a `World` + `GameLoop` + fake clock together. Options: `{ fixedDt?, maxDt? }`. Returns `{ world, loop, clock, step(dt), stepFrames(n, dt) }` — call `step` / `stepFrames` in tests instead of `loop.start()`. |
| `createHeadlessContext<S>(opts?)`                    | RN-free, Skia-free stand-in for the React `GameContextValue` minus `audio` / `renderer` / `batch`, for loop-harness tests. Options: `CreateTestWorldOptions` + `{ viewportWidth?, viewportHeight?, scenes?: S }` — both viewport values or neither (one alone throws `RangeError`; neither leaves `Camera2D`'s 0×0 default). Returns `HeadlessContext<S>`: the underlying `createTestWorld` members (`world`, `loop`, `clock`, `step`, `stepFrames`) plus `camera: Camera2D` (real), `input: MockInputManager`, `assets: AssetManager` (same resolve-`null` loader `GameView` defaults to), `sheet: SpriteSheet` and `scenes: S`. `loop.onLateUpdate` runs `camera.update(dt)` then `input.update()` exactly as `GameView` wires it, so a shake moves `effectiveX` / `effectiveY` and per-frame pointer flags clear as frames step. `sheet` is permissive: one 8×8 frame named `headless`, `frameMap.get` always `0`, `frameMap.has` always `true`, so `getFrame(sheet, anyName)` resolves. `scenes` is passed through by identity, with `S` inferred from it (omitted: `HeadlessContext<undefined>`), because the real context's `SceneManager` lives in `@flare-engine/scene` (tier 3), above this package (tier 2.5). |
| `MockInputManager` / `createMockInputManager()`      | Extends `@flare-engine/input` `InputManager` with `press(x, y, id = 0)`, `move(x, y, id = 0)`, `release(x, y, id = 0)`, `tap(x, y, id = 0)` (press→release) for scripted pointer sequences. `createMockInputManager()` is the factory. No native bridges.        |
| `serializeScene(world, components)`                  | Snapshots every entity's matching component data into a stable JSON-ish object. Stable key order enables diffing.                                                                             |
| `snapshotsEqual(a, b)`                               | Deep equality for two scene snapshots. Useful for regression tests that record a known-good state.                                                                                            |
| `createBenchSession(opts?)` | `opts: { seed?: number }` (default seed = 1). Saves `Math.random`, installs a `SeededRNG(seed)`-backed replacement. Returns `BenchSession { rng, setFlag, getFlag, done, whenDone, end }`. `done()` resolves `whenDone` (idempotent — second call is a no-op, never rejects). `end()` restores `Math.random` (idempotent). Flags stored in a plain `Record<string, boolean>`; `getFlag` returns `false` if unset. **Do not nest sessions.** A **test-runner primitive**: it monkey-patches `Math.random` for the life of the session, and `whenDone` is a Promise for a test to `await`, not a synchronous flag a render loop can poll. In-app bench harnesses and their done-latches are **consumer-owned** — no runtime package re-exports this. An app that wants the seeded session at runtime may list `@flare-engine/testing` as a regular `dependency` (see the implementation notes for what that pulls in). |
| `defineSnapshot<S>(schema)` | `schema: SnapshotSchema` — `{ [key: string]: SnapshotProjector }` where `SnapshotProjector = { query: readonly ComponentDef<unknown>[], project(world, id): unknown }`. Returns a `(world: World) => { [K in keyof S]: readonly unknown[] }` snapshot function. For each key: queries matching entity ids, sorts ids for call-to-call stability, maps `project(world, id)`. Acceptable to allocate one array per key per call — not a hot path. |
| `countAllocations(fn, calls = 200)` | **Entry `@flare-engine/testing/alloc`, Bun only** (imports `bun:jsc`; the package root does not import it). `fn: () => void`, `calls`: calls per measured window, a positive integer or `RangeError`. Returns the heap objects created by `calls` consecutive calls of `fn`: `0` for a path that allocates nothing, `calls` for one object per call. Per window it forces a collection, reads `heapStats().objectTypeCounts`, runs the calls, reads the counts again with no collection in between, subtracts the same measurement over zero calls type by type, and sums what is left, leaving out the engine's own shapes and compiled code (`Structure`, `PropertyTable`, `SymbolTable`, code blocks). Tested on Bun 1.3.11 and 1.4.5. It measures up to 20 windows, stopping at the first that reads 0, and returns the smallest count, so `fn` runs between `calls` and `20 * calls` times. Limits: a long window can let the garbage start a collection mid-window and read too low; an object the JIT removes because it never leaves its function is not created and not counted; an allocation not made in every window (one-off growth) is not reported. Not a `heapUsed` delta, which moves with collections and not with allocations. |

**Implementation notes:**

- Depends on `@flare-engine/assets`, `@flare-engine/core`, `@flare-engine/ecs`, `@flare-engine/input`, `@flare-engine/math`, `@flare-engine/render` (all `workspace:*`, all externalized by the build — never inlined). None of them declares a peer dependency, so an app that lists `testing` as a regular `dependency` for a runtime `createBenchSession` adds only these engine packages to its bundle.
- Bench harnesses that ship inside an app — the scenario runner, a synchronous done-latch, flags, reporting — are consumer-owned. The engine ships none and will not re-export `createBenchSession` from a runtime package; `createBenchSession` wraps one deterministic scenario inside a test runner.
- `createFakeClock` returns functions compatible with `GameLoop`'s `tick` / `cancelTick` hooks — no monkey-patching required.
- Reverse usage: `@flare-engine/core` tests may import from `@flare-engine/testing` as a dev-only consumer (turbo's package graph remains acyclic — testing → core runtime, core → testing devDep). The tests of `audio`, `debug`, `dynamics`, `particles` and `progression` import `@flare-engine/testing/alloc` this way; none of the five is among `testing`'s dependencies.
- `createBenchSession` is the backbone for deterministic bench scenarios and the planned PT agent-QA epic (Tier-1 headless `GameSnapshot` + critic workflow).

---

## Layer 3.5: UI Kit (OSS-launch addition)

### `@flare-engine/ui`

Themed UI primitives + focus navigation + flex-like layout resolver for HUDs, menus, and modals. React Native peer dep only — no Skia dep, so menus render through the platform view tree.

| API                                                             | Description                                                                                                                                                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Theme` (`darkTheme`, `lightTheme`)                             | Design tokens: `colors`, `spacing` (xs…xl), `radii`, `typography` (sizeXs…sizeXl, optional fontFamily / fontFamilyMono).                                                                                |
| `ThemeProvider` / `useTheme()`                                  | React context to inject a theme into the subtree. `useTheme()` always returns a theme (`darkTheme` by default).                                                                                        |
| `createFocusManager(opts?)` / `FocusManager`                    | Pure logic. `register(node) → dispose` (registering an already-registered id updates that node in place — it keeps its tab-order position and focus is unchanged), `unregister`, `focus(id)`, `blur`, `next` / `prev`, `activate` (fires focused node's `onActivate`; skipped when that node is disabled), `getFocused`, `getOrder`, `subscribe(listener) → dispose`. `opts: FocusManagerOptions` — `refocusOnUnregister` (default `false`): when the focused node unregisters, focus clears to `null`; `true` moves it to the first node in tab order instead. Subscribers are notified either way, and a later `next()` / `prev()` starts from the first / last node. A focused node that unregisters (through `unregister` or the disposer) gets its `onBlur` first, before the refocused node's `onFocus` and before subscribers. `next()` / `prev()` from a focused node that was re-registered as `disabled` step from its place in tab order (`tabIndex`, then registration order): `next()` to the first enabled node after it, `prev()` to the last one before it, wrapping as usual. The default was `true` before 0.5.0 ([ADR-0012](adr-0012-0-5-0-breaking-set.md)); `createFocusManager({ refocusOnUnregister: true })` keeps that behaviour, and a `FocusProvider` given no `manager` creates its own with the default. |
| `FocusProvider` / `useFocusManager()`                           | Supplies a shared `FocusManager` through context and re-renders consumers on every focus change.                                                                                                       |
| `createFocusKeyboardDriver(manager, keys, opts?)`               | Poll-based keyboard driver. `keys` is structural `{ wasPressed(code): boolean }` — no `@flare-engine/input` dep; `createKeyboard()` is assignable. Defaults: `next` = ArrowDown/ArrowRight/Tab, `prev` = ArrowUp/ArrowLeft, `activate` = Enter/Space. Call `driver.update()` once per frame; drives the reactive `FocusManager` path. |
| `resolveLayout(container, children)`                            | Pure flex-like resolver. Inputs: `{ width, height, direction: 'row' \| 'column', gap?, padding?, justifyContent?, alignItems? }` + per-child `{ basis?, grow?, crossSize? }`. Returns `LayoutRect[]`. |
| `Panel`                                                         | Themed container. Variants: `surface` \| `elevated`. Padding + radius tokens. Optional `ref` (`Ref<ComponentRef<typeof View>>`) is passed to the root `View`.                                                                                                    |
| `Label`                                                         | Themed `<Text>`. Variants: `xs…xl`. Tones: `default`, `muted`, `accent`, `danger`, `success`, `warning`. Optional `mono`. Truncation: `numberOfLines`, `ellipsizeMode` (typed from `TextProps['ellipsizeMode']`), `adjustsFontSizeToFit`, `minimumFontScale` — forwarded straight to RN `Text`; omitting any prop preserves existing behaviour. Optional `ref` (`Ref<ComponentRef<typeof Text>>`) is passed to the root `Text`. |
| `Button`                                                        | Focusable, themed button. Variants: `primary`, `secondary`, `ghost`, `danger`. Auto-registers with `FocusManager` when present; draws a focus ring on focus. `tabIndex` controls traversal order. A press focuses the button through the manager; `focusOnPress: false` (default `true`) skips that so a tap on a touch-first screen leaves no ring, while `onPress` still fires. Optional `ref` (`Ref<ComponentRef<typeof View>>`) is passed to the root `Pressable`. |
| `ProgressBar`                                                   | 0..1 bar. Clamps NaN / out-of-range values. Theme-driven track + fill, overridable.                                                                                                                    |
| `HUDBar`                                                        | Labeled `ProgressBar` for HP / MP / XP. Color by `kind` (`hp` → danger, `mp` → accent, `xp` → success, `custom`). Optional numeric readout.                                                            |
| `List`                                                          | Row or column stack with consistent gap (theme default or explicit).                                                                                                                                   |
| `Modal`                                                         | Absolute-positioned overlay with backdrop and centered `Panel`. Dismiss via `onBackdropPress` (omit for non-dismissable).                                                                              |

**Implementation notes:**

- React + React Native are **peer deps**; the package itself only ships theme tokens, focus logic, layout math, and thin view wrappers.
- `FocusManager` is the single source of truth for keyboard / gamepad navigation. `createFocusKeyboardDriver` ships the keyboard driver (arrows/Tab/Enter/Space); gamepad wiring lands in stage 11.4 without any UI-kit changes.
- `@flare-engine/ui/focus` is a second entry point exporting only the focus core — `createFocusManager`, `createFocusKeyboardDriver` and their types (`FocusManager`, `FocusManagerOptions`, `FocusNode`, `FocusKeyboardDriver`, `FocusKeyboardDriverOptions`, `FocusKeySource`). Its module graph has no `react` or `react-native` import, so a `bun test` / Node harness can drive focus without React Native installed. `.` re-exports the same names.
- `resolveLayout` is pure and allocation-light (one output array); useful for Skia-rendered HUD that needs deterministic pixel positions outside the React Native flex engine.
- Component tests use a hand-rolled React/RN mock (see `tests/primitives.test.ts` pattern); all component props are exercised. The heavy-logic modules (`theme`, `focus`, `layout`) are also fully unit-tested.
- All `style` props are typed `StyleProp<ViewStyle>` (or `StyleProp<TextStyle>` on `Label`), so callers may pass an array, `null`, or a plain object — the same convention as every RN primitive.
- Pan Tvardowski menus + HUD consume `@flare-engine/ui` end-to-end (M9.1).

---

### `@flare-engine/input` — gamepad + remap (stage 11.4 extension)

Extends the existing input package with poll-based gamepad state, a platform-agnostic source, and a persistent remap table. Touch/pointer APIs are unchanged.

| API                                                              | Description                                                                                                                                                                       |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GamepadButton` / `GamepadAxis`                                  | W3C Standard Gamepad constants (A..Home, LeftX..RightY).                                                                                                                          |
| `GamepadState` / `GamepadSnapshot`                               | Poll-time state (`connected`, `buttons[]` with `pressed` / `value` / `justPressed` / `justReleased`, `axes[]`, `timestamp`) vs raw snapshot (just values, no edges).    |
| `createGamepadState(index?, buttons?, axes?)`                    | Allocates a fresh state with zeroed buttons and axes.                                                                                                                             |
| `updateGamepadFromSnapshot(state, snapshot, deadZone?)`          | Applies a snapshot in place; recomputes `justPressed` / `justReleased`; clamps axes to `[-1, 1]`, zeroes them inside the dead zone and rescales beyond; handles disconnect (`null` snapshot). |
| `resetGamepadFrame(state)` / `isButtonDown` / `wasButtonPressed` / `wasButtonReleased` / `getAxis` | Per-frame edge reset + convenience accessors.                                                                    |
| `GamepadSource` / `createWebGamepadSource(nav?)`                 | Platform abstraction: `poll() → (GamepadSnapshot \| null)[]`. Web source wraps `navigator.getGamepads`; `nav` is the exported `NavigatorLike`, whose `getGamepads` yields exported `WebGamepad` entries. Native adapters inject their own source. No native peer dep in-package. **Freshness:** every call returns fresh objects — an implementation must not reuse or mutate a previously-returned snapshot, or its `buttons`/`axes` arrays, so a caller may retain one across frames.  |
| `RemapTable` / `createIdentityRemap` / `applyRemap` / `applyRemapInto` | Pure remap table (`buttons: number[]`, `axes: {index,invert,scale}[]`). `applyRemap(snapshot, table)` returns a new logical-ordered snapshot. An axis is `raw × scale`, negated when `invert` is set; the remap does not clamp it, but `updateGamepadFromSnapshot` (and so `InputManager.pollGamepads`, which remaps first) clamps each axis to `[-1, 1]` afterwards. A `scale` above 1 therefore makes the axis reach 1 or -1 sooner and never go past it (`scale: 2` reads 1 for a raw 0.5, 0.75 and 1 at `deadZone` 0); to make movement faster, multiply the value that is read. `applyRemapInto(snapshot, table, out)` writes the same result into the caller-owned `out` and returns it: `out.buttons` / `out.axes` are resized to the table and their records reused, so an `out` already at the table's size allocates nothing. `out` must not be `snapshot`. |
| `saveRemap(store, key, table)` / `loadRemap(store, key)`         | Persistence against the `RemapStore` interface (matches `@flare-engine/storage.StorageAdapter`; declared locally to avoid a hard cross-layer dep).                                |
| `InputManager.gamepad(index)` / `setGamepadDeadZone` / `setGamepadRemap` / `pollGamepads(source)` | New manager surface: lazily allocates per-slot state, applies remap then dead zone, resets per-frame edges in `update()`.            |

**Implementation notes:**

- Dead zones rescale `[deadZone, 1] → [0, 1]` so inputs remain smooth past the threshold.
- `GamepadSource` is the seam for the native backend — ship `createWebGamepadSource` now; `react-native-gamepad` adapter lands alongside the demo wiring.
- `RemapStore` is intentionally a two-method subset of `StorageAdapter`; consumers pass their already-constructed storage adapter.

---

### `@flare-engine/input` — keyboard (OSS-M1a)

Adds buffered keyboard state with per-frame edge flags, a platform-neutral injection API, and an action binding resolver.

| API | Description |
| --- | --- |
| `KeyboardState` / `createKeyboard()` | Per-code buffered state: `isDown`, `wasPressed`, `wasReleased` edge flags. `keyDown(code)` / `keyUp(code)` are the **platform-neutral injection points** — web feeds them via `attachKeyboardListeners`; mobile/RN feeds them from a hardware-keyboard native module or an on-screen source. OS auto-repeat is de-edged by `pressButton`'s `if(!isPressed)` guard. |
| `attachKeyboardListeners(kb, target)` | Web turnkey adapter. `target` is structural `{ addEventListener, removeEventListener }` — no DOM-types dep; pass `window` on web. Registers `keydown`, `keyup`, and `blur` handlers; `blur` calls `kb.clear()` (stuck-key guard). Returns a detach fn. Does NOT call `preventDefault` — real game loops attach their own page-level listener for that. |
| `KeyBindings` | `Readonly<Record<string, readonly string[]>>`. Action → `KeyboardEvent.code` array map. Multiple codes OR-reduce (any bound key triggers the action). |
| `isActionDown` / `wasActionPressed` / `wasActionReleased` | Action resolvers over a `KeyBindings` map. `wasActionReleased` fires only when the last held bound key lifts (any bound key still held → false). These are the keyboard analog of gamepad navigation; `applyRemap` / `RemapTable` remain gamepad-only. |
| `InputManager.keyboard` | `readonly KeyboardState` — `update()` calls `kb.reset()` automatically each frame. |

**Implementation notes:**

- Edge buffering reuses `VirtualButtonState` + `pressButton` / `releaseButton` / `resetButtonFrame` per code slot. Slots are lazy-allocated on first `keyDown`; subsequent calls are zero-alloc.
- `clear()` calls `releaseButton` over all slots (no-op for unheld keys via the `if(isPressed)` guard) — mirrors the gamepad-disconnect path so consumers see keys go up on blur.
- Key binding is a caller-owned `KeyBindings` object; `applyRemap` / `RemapTable` remain gamepad-only — the two surfaces are intentionally separate.

---

## Layer 3.5: Post-processing (OSS-launch addition)

### `@flare-engine/postfx`

Composable Skia RuntimeEffect pipeline: vignette, bloom, CRT, chromatic aberration, grayscale flash. The runtime compiles SkSL on first use and short-circuits to a passthrough on devices without `RuntimeEffect` support.

| API                                                                            | Description                                                                                                                                                            |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EffectKind`                                                                   | Union: `'vignette' \| 'grayscale-flash' \| 'chromatic-aberration' \| 'crt' \| 'bloom' \| 'god-rays' \| 'color-grading-lut'`.                                           |
| `createVignette` / `createGrayscaleFlash` / `createChromaticAberration` / `createCrt` / `createBloom` / `createGodRays` | Factory helpers returning an `Effect` (id, enabled, typed uniforms). Sensible defaults per effect. `createGodRays` defaults: `lightX=0.5`, `lightY=0.1`, `color=[1,0.95,0.8]`, `intensity=0.6`, `decay=0.96`, `density=0.5`, `weight=0.4`, `samples=48`. `createVignette` accepts optional `color?: readonly [number, number, number]` (default `[0,0,0]`) — the RGB hue the dark zone fades toward; `[0,0,0]` is pure black (backward-compatible). |
| `createColorGradingLut(id, uniforms)` → `Effect<'color-grading-lut'>`         | Factory for the LUT color-grading effect. `id` leads and is required, matching the other `create*` factories — `uniforms` cannot default because `lut` is mandatory, so `id` carries no default (Biome `useDefaultParameterLast`). `uniforms.lut` (required) is a 4096×64 RGBA `SkImageLike` — a 64³ LUT encoded as a horizontal B-tile strip. `uniforms.intensity` defaults to `1.0`. First effect to consume the Convention-A child-texture path added in #118. Helper: `createNeutralLutBytes()` returns identity LUT bytes; host wraps them via `Skia.MakeImage`. |
| `createNeutralLutBytes()` → `Uint8Array`                                       | Pure-TS helper (no Skia dep). Returns `4096 * 64 * 4` RGBA bytes forming the identity 64³ LUT strip. Pass to `Skia.MakeImage` to get a passthrough `lut` for `createColorGradingLut`. |
| `EffectChain`                                                                  | Ordered pipeline: `add` / `insert` / `remove` / `move` / `get` / `setEnabled` / `setUniforms` (kind-checked) / `clear` / `enabled()` iterator. Duplicate ids throw.    |
| `createPostFxController(options)` → `PostFxController`                        | High-level controller that owns an `EffectChain` + `PostFxRuntime` and adds game-common conveniences. `options.effects` — ordered `Effect[]` seeded into the chain; `options.skia` — optional Skia module; `options.flash` — optional `{ id, decay? }` hit-flash binding. Methods: `triggerHitFlash()` spikes the flash to 1; `triggerTimed(effectId, decayMs)` enables a named effect immediately and auto-disables it after `decayMs` ms of accumulated `update(dt)` time — uniforms are restored to the pre-trigger snapshot on expiry, re-triggering before expiry resets the countdown, no-op when `effectId` absent from chain; `update(dt)` advances the flash decay and all timed-trigger countdowns; `buildPass(w, h)` delegates to `runtime.buildPass` and returns that same runtime-owned result (see the ownership rule on `createPostFxRuntime` below); `setMotionScale(k)` forwards to `EffectChain.setGlobalIntensity`. The two timed-trigger Maps (`timedRemaining`, `timedRestore`) are allocated once at construction — no hot-path allocation. |
| `createPostFxRuntime(skia)`                                                    | Compiles shaders against a Skia-like module: `compile(kind)` (cached), `packUniforms(effect, w, h)` (per-kind Float32Array), `buildPass(chain, w, h) → CompiledPass[]`, `apply(canvas, chain, source, w, h)` (compositor, see below). **`buildPass` ownership:** the returned array, its pass objects and their `uniforms` buffers belong to the runtime and are rewritten by the next `buildPass` call on it, whichever chain that call is given — each runtime returns the same array on every call. Copy what must outlive the call. Treat the result as read-only: do not write into the array, a pass object or its `uniforms` (the `CompiledPass[]` return type does not enforce this). A `uniforms` buffer is replaced only when its slot needs a different length, and a `children` array is replaced, never written into, when its contents change. `packUniforms` still returns a new `Float32Array` per call. |
| `runtime.apply(canvas, chain, source, width, height): void`                   | Compositor hot path. For each enabled pass: `pass.shader.makeShader(uniforms, [source, ...pass.children])` → `paint.setShader(...)` → `canvas.drawImageRect(source, srcRect, dstRect, paint)`. No-ops when `supported === false`, `source === null`, chain has 0 enabled effects, or the injected Skia module has no `Paint` factory. Compositor paint allocated lazily once and reused (zero-alloc). Convention-A threading: `source` is always `children[0]`; any extra sampler children (e.g. LUT from #122) follow as `children[1+]`. |
| `CompiledPass`                                                                 | `{ id, kind, shader, uniforms, children }` — what the renderer consumes per-effect per-frame. See Convention A below. A pass returned by `buildPass` belongs to the runtime: the next `buildPass` call on that runtime rewrites its fields and its `uniforms` buffer in place, so copy a pass (and its `uniforms`) to keep it across frames, and do not write into it. |
| `SkImageLike`                                                                  | Structural stub for a Skia image handle (`{ readonly _skImageBrand?: never }`). No Skia import required; renderers assign real `SkImage` values to `children`.          |
| `SkiaPaintLike`                                                                | Structural stub for a Skia paint handle: `{ setShader(shader: unknown): void }`. Declared in `@flare-engine/postfx` so the compositor hot path is testable without a GPU. |
| `SkiaCanvasLike`                                                               | Structural stub for a Skia canvas handle: `{ drawImageRect(image, src, dst, paint): void }`. Used as the `canvas` argument to `runtime.apply`. |
| `SkRectLike`                                                                   | Structural stub: `{ x, y, width, height }`. Used by `SkiaCanvasLike.drawImageRect`.                                               |
| `VIGNETTE_SKSL` / `GRAYSCALE_FLASH_SKSL` / `CHROMATIC_ABERRATION_SKSL` / `CRT_SKSL` / `BLOOM_SKSL` / `GOD_RAYS_SKSL` / `COLOR_GRADING_LUT_SKSL` | Raw shader sources, exported for advanced consumers.                                                          |
| **Weather PostFx Effects** | `createWeatherRain(id?, uniforms?) → Effect`, `createWeatherSunShaft(id?, uniforms?) → Effect`, `createWeatherDarkVignette(id?, uniforms?) → Effect`, `createWeatherClouds(id?, uniforms?) → Effect`. EffectKind values: `weather-rain \| weather-sun-shaft \| weather-dark-vignette \| weather-clouds`. All consume `uniform shader src` and layer over the scene. Packed uniforms: rain=[resW,resH,intensity,direction,scrollOffsetY,color.r,color.g,color.b,density,streakLen] (**10 floats**; color defaults `[1,1,1]`; density default `0.5`; streakLen default `0.15`); sun-shaft=[resW,resH,intensity,direction]; dark-vignette=[resW,resH,intensity]; clouds=[resW,resH,intensity,scrollOffsetX,direction]. `WeatherRainUniforms` has optional `color?: readonly [number,number,number]` (default `[1,1,1]`), optional `density?: number` (default `0.5`, fraction of columns carrying a drop), optional `streakLen?: number` (default `0.15`, lit fraction of each repeat period). `scrollOffsetY` is a **normalized fall phase in [0,1)** — caller increments by `speed * dt / screenHeight` and wraps with `fract` each tick. SKSL exports: `WEATHER_RAIN_SKSL`, `WEATHER_SUN_SHAFT_SKSL`, `WEATHER_DARK_VIGNETTE_SKSL`, `WEATHER_CLOUDS_SKSL`. Rain model: aspect-corrected UV rotated by `direction`; column sawtooth `fract(fallAxis * tiling - scrollOffsetY + phase)` produces falling streaks (not whole-column blink); hash-based dropout keeps `density` fraction of columns active; 2 parallax layers (near: COLS=45/tiling=6/brightness=1.0; far: COLS=85/tiling=11/brightness=0.5) combined with `max`; thin per-column xMask; alpha-over `mix` blend (not additive). No refraction tap. `COMPOSITE_SKSL` composite pass adds `uniform float3 weatherColor` (default `[1,1,1]`) at packed indices [19,20,21] plus `weatherDensity` [22] and `weatherStreakLen` [23] (**24 floats total**); `CompositeUniforms` has `weatherColor`, `weatherDensity`, `weatherStreakLen`. `weatherScrollY` [18] is a normalized [0,1) fall phase (same contract as standalone). |

**Implementation notes:**

- Skia is an **optional peer dependency** (`@shopify/react-native-skia >=2.0.0`). Runtime uses an injected `SkiaPostFxModuleLike` so the orchestration is fully testable without a GPU.
- `supported` reports whether `Skia.RuntimeEffect.Make` exists; callers fall through to a no-op pipeline when unsupported (explicit fallback path).
- Uniform layouts are per-kind Float32Arrays (see `packUniforms`); resolution is passed via `(width, height)` for shaders that need it.
- `runtime.apply` is the compositor entry point (added #161). The injected `SkiaPostFxModuleLike` gains an optional `Paint?(): SkiaPaintLike` factory; when absent `apply` is a no-op (backwards-compatible with all existing consumers of `buildPass`).
- Actual pixel composition can be done via `runtime.apply`; `buildPass` remains available for renderers that prefer manual control.
- `GOD_RAYS_SKSL` is a single-pass volumetric light scattering shader (GPU Gems 3, Ch. 13). SkSL requires loop counts to be compile-time constants, so the shader declares `const int MAX_SAMPLES = 64` and uses an `if (float(i) >= u_samples) break` guard inside the loop — this keeps the shader compilable while allowing runtime-configurable sample counts (1–64, clamped at pack time).

**Convention A — `CompiledPass.children`:**
`children` holds *extra* sampler children only, excluding the implicit `src` scene texture. The renderer binds `src` itself as `children[0]` at draw time. For most built-in effects (which declare only `src`) `children` is always the frozen `EMPTY_CHILDREN` sentinel — a single allocation shared across every pass, keeping `buildPass` zero-alloc on the hot path. `color-grading-lut` is the first effect that populates `children`: it sets `children[0]` to the caller-supplied `lut` image so the renderer can bind it as the second `uniform shader` slot.


---

### `@flare-engine/localization`

**Responsibility.** Localized string tables, locale negotiation, ICU-style plural + interpolation, hot-reload of tables in dev.

| API | Description |
| --- | --- |
| `LocalizationManager` | Owns active locale + tables. `t(key, values?)` renders a message; falls through from active → fallback → raw key. |
| `setLocale(code)` / `negotiateLocale(requested[])` | Direct set or best-match pick against available locales. |
| `setTable(locale, table)` | Replace a locale's flat `Record<string, string>` in place. Emits `onChange` when the active locale is targeted — enables hot-reload. |
| `onChange: Signal<LocaleCode>` | Fires when the active locale changes or its table is replaced. |
| `formatMessage(tpl, values, locale)` | Stateless renderer supporting `{var}` interpolation and `{count, plural, =0 {...} one {# x} other {# xs}}`. `#` = numeric value. |
| `resolveLocale(requested, available, fallback)` | Case-insensitive BCP-47 matcher: exact → language-only → fallback → first available. |
| `pluralCategory(locale, n)` | CLDR-inspired classifier for `en`, `pl`, `ru`, `fr`, `ar`, `ja/ko/zh`, etc. Unknown locales fall back to English rules. Whole-millions rule: in `fr`, `es`, `it`, `pt` and `pt-PT` a count that is a non-zero integer multiple of 1,000,000 is `many`; a message with no `many` branch renders its `other` branch. |
| `formatTimestamp(ts, locale, options?)` | Format a Unix timestamp (milliseconds) using `Intl.DateTimeFormat`. Returns `options.fallback` (default `''`) for `ts <= 0` or on any `Intl` error (unsupported locale, constrained runtime). `options.dateStyle` defaults to `'short'`. `options.timeStyle` defaults to `'short'` when `options` is omitted; omit `timeStyle` from the options object to get a date-only result. Never throws. Safe on Bun (V8), React Native Hermes (≥ 0.70), and web. |
| `FormatTimestampOptions` | Type: `{ dateStyle?: 'full' \| 'long' \| 'medium' \| 'short'; timeStyle?: 'full' \| 'long' \| 'medium' \| 'short'; fallback?: string }`. |

**Implementation notes:**

- Single hard dep: `@flare-engine/events` (`Signal`).
- Plural parser handles top-level branches only — nested `{…, plural, …}` is not supported (not needed for our message catalogue).
- Malformed placeholders emit the remainder literally instead of throwing — safer during locale hot-reload.
- `formatTimestamp` produces locale-formatted date/time strings — it does not introduce translatable message keys. No changes to string tables or `keys.ts`.

---

### `@flare-engine/deep-links`

**Responsibility.** URL → scene+params routing with pluggable platform sources (web history, native `Linking`, in-memory for tests).

| API | Description |
| --- | --- |
| `DeepLinkRouter` | `.register(pattern, scene)` / `.registerAll(defs[])`. Supports literal segments, `:param` captures, and a trailing `*` wildcard that binds the rest into `params.rest`. First-match wins. |
| `.match(url): DeepLinkMatch \| null` | Parses scheme/host/path/query and runs it through the registered routes. Path params override query params of the same name. |
| `DeepLinkManager` | Wires a `DeepLinkSource` to a router. `start()` / `stop()` manage the subscription; `handle(url)` runs a URL manually. `onMatch` / `onUnmatched` signals. `current` holds the last match. |
| `createMemorySource(initial?)` | Test + notification-bridge source with `push(url)`. |
| `createWebSource(window)` | Bridges `popstate` + `location.href`; `window` is the exported `WebWindowLike`. Exposes `notify(url)` for programmatic `history.pushState` calls. |
| `createNativeSource(linking)` | Wraps an RN-`Linking`-shaped module (`getInitialURL` + `addEventListener('url', ...)`). |
| `parseUrl(url)` | Stateless parser: returns `{ scheme, host, segments, query } \| null`. Percent-decodes; strips fragments; `+` → space in query. |

**Implementation notes:**

- No RN/DOM imports — platform types are the exported interfaces `WebWindowLike` and `LinkingLike`. Host apps wire real globals.
- Parser is intentionally minimal (no username/password, no validation of scheme). Good enough for `scheme://host/path?query`.

---

### `@flare-engine/share`

**Responsibility.** Cross-platform screenshot capture (Skia `makeImageSnapshot`) + share-sheet orchestration with pluggable transports.

| API | Description |
| --- | --- |
| `captureScreenshotAsync(source, options?): Promise<Screenshot \| null>` | `source.makeImageSnapshot()` → `AsyncSkiaImageLike`, whose `encodeToBytes` and `encodeToBase64` return a value (react-native-skia up to 3.8.1) or a promise of it (from 3.9.0). Awaits `encodeToBytes`, then `encodeToBase64`, and derives whichever encoding is missing from the other. Resolves to `{ bytes, base64, format, width, height }` with both encodings populated, or to `null` when there is no image or no encoder gives a result. Rejects when an encoder throws or rejects. `source` is an `AsyncCaptureSource`; every `CaptureSource` is one. |
| `captureScreenshot(source, options?): Screenshot \| null` | **Deprecated** — use `captureScreenshotAsync`; removal is planned for the minor that moves Flare to react-native-skia 3. The same capture with encoders that return their value at once (`SkiaImageLike`). |
| `ImageFormat` / `CaptureOptions` | `'png'` (default) or `'jpeg'`; JPEG `quality` defaults to 90. |
| `bytesToBase64` / `base64ToBytes` | Platform-agnostic binary-safe codecs used internally and exported for host apps. |
| `ShareManager` | `.register(transport)` then `.share(payload)`. Picks the first transport whose `canShare(payload)` returns true. Returns `{ dispatched, via: 'web-share' \| 'web-clipboard' \| 'native' \| 'noop' }`. |
| `createWebShareTransport(navigator, File?)` | Bridges `navigator.share` (with optional `File` ctor for attaching screenshots via `files: [...]`). `navigator` is the exported `WebNavigatorLike`; the ctor is a `FileCtorLike`. |
| `createWebClipboardTransport(navigator)` | Fallback that writes `message + url` to `navigator.clipboard`. Takes the same `WebNavigatorLike`. |
| `createNativeShareTransport(rnShare)` | Wraps an RN `Share`-shaped module; inspects `action` to report dispatched vs dismissed. A `screenshot` goes out as `url: data:image/<format>;base64,…` when `url` is unset (iOS attaches it as the image; an explicit `url` wins); Android's RN `Share` forwards only `title` and `message`. |
| `createExpoShareTransport(sharing, files)` | Shares a `screenshot` as an image file through an `expo-sharing`-shaped module (`ExpoSharingLike`); this is the path that puts an image on the Android share sheet. `canShare` is true only when the payload has a `screenshot`, so registered before `createNativeShareTransport` it takes screenshot payloads and lets text-only ones fall through. `share` checks `isAvailableAsync()`, calls `files.writeBase64File('screenshot.<format>', base64)`, then `shareAsync(uri, { mimeType: 'image/<format>', dialogTitle: title })`. The file is shared alone: `message` and `url` are dropped. Returns `{ dispatched: true, via: 'native' }` once the sheet has opened (`expo-sharing` reports no outcome), `{ dispatched: false, via: 'native' }` when `isAvailableAsync()` resolves false (nothing is written); writer and `shareAsync` rejections propagate. |
| `ShareFileWriterLike` | `{ writeBase64File(name: string, base64: string): Promise<string> }`. App-supplied writer that stores base64 data in a shareable file (typically `expo-file-system`'s cache directory) and resolves to its URI. Adapters for the `File` API and for `expo-file-system/legacy` are in the package README. |

**Implementation notes:**

- Zero hard deps — Skia, RN, and the DOM are all structural `*Like` interfaces declared locally.
- `ShareManager` is the public entry point; transports are stateless and composable. Cascade order is registration order.

---

### `@flare-engine/a11y`

**Responsibility.** Central accessibility state. Consumed by `animation`, `postfx`, and `ui` to dampen or neutralize motion/contrast/scale per user preference. Full screen-reader pass deferred post-launch.

| API | Description |
| --- | --- |
| `A11yManager` | Owns `{ reducedMotion, contrast: 'normal' \| 'high', uiScale }`. Mutators: `setReducedMotion`, `setContrast`, `setUiScale`, `update(patch)`. `onChange` fires only on real diffs. |
| `settings` | Read-only snapshot — replaced (not mutated) on every change, so equality checks work. |
| `motionScale({reducedMotion}, base=1)` | Returns `0` under reduced motion, else `base`. Drop-in multiplier for camera shake / tween intensity. |
| `dampenedMotion({reducedMotion}, base, factor=0.2)` | Softens but preserves the effect (good for subtle chromatic aberration, vignette pulse). |
| `pickContrast({contrast}, normal, high)` | Token picker for UI color choices. |
| `contrastRatio(fg, bg)` | WCAG 2.x contrast ratio between two `Color` values. Order-independent; range [1, 21]. Delegates to `Color.contrastRatio`. |
| `wcagLevel(ratio, largeText?)` | Classify a contrast ratio: normal text — `ratio >= 7.0` → `'AAA'`, `>= 4.5` → `'AA'`, else `'fail'`; large text (≥ 18pt normal / ≥ 14pt bold, `largeText = true`) — `>= 4.5` → `'AAA'`, `>= 3.0` → `'AA'`, else `'fail'`. Thresholds are inclusive (WCAG "at least"). |
| `deltaE(a, b)` | OKLab Euclidean distance (ΔE) between two `Color` values. Delegates to `Color.deltaEOk`. Rule of thumb: < 0.05 = imperceptibly similar; > 0.1 = distinguishable. |
| `isDistinguishable(a, b, threshold?)` | Returns true when `deltaE(a, b) >= threshold` (default 0.1). The threshold is a design-level constant — tune per visual layer. |
| `auditColors(fg, bg, options?)` | Convenience composite: returns `AuditResult { contrastRatio, wcagLevel, deltaE, distinguishable }`. Options: `{ largeText?, deltaEThreshold? }`. Never throws. |
| `WcagLevel` | Type: `'fail' \| 'AA' \| 'AAA'`. |
| `AuditResult` | Type: `{ contrastRatio: number; wcagLevel: WcagLevel; deltaE: number; distinguishable: boolean }`. |
| `AuditOptions` | Type: `{ largeText?: boolean; deltaEThreshold?: number }`. |

**Implementation notes:**

- No platform wiring; hosts bridge OS prefs (`AccessibilityInfo.isReduceMotionEnabled`, `prefers-reduced-motion`) by calling `update()` on startup.
- Deps: `@flare-engine/events` (`Signal`) + `@flare-engine/math` (`Color`).
- `audit.ts` delegates all math to `Color.contrastRatio` and `Color.deltaEOk` — no new math, no Skia dep. ΔE is OKLab (not CIE76/CIE94) because `math.Color` already implements OKLab and it is perceptually uniform.

---

## Tooling (OSS-launch addition)

No single `LAYER_MAP` tier — `cli` and `create` are 4, `devtools` is 3. See [architecture.md](architecture.md#layer-diagram).

Node-only developer tools. Not shipped to device; excluded from device bundle size budgets.

---

### `@flare-engine/cli` (Node-only)

**Responsibility.** Pure Node dev tool exposing three commands that preprocess art/map assets and scaffold new apps. Also exports its command bodies as async functions so CI, tests, and integrations can call them programmatically without shelling out.

| API | Description |
| --- | --- |
| `flare pack-atlas <input> [--out <dir>] [--padding N] [--max-size N] [--format png\|webp]` | Sprite folder → TexturePacker-compatible JSON + atlas PNG consumable by `@flare-engine/assets`. Default `--padding 2`, `--max-size 2048`, `--format png`. |
| `flare tiled-to-flare <tmj> [--out <file>] [--no-embed-tilesets]` | Tiled `.tmj` → Tiled-shaped JSON accepted directly by `@flare-engine/tilemap`'s `parseTiled` — a pass-through of the original layer/tileset objects (`type`, `properties`, tileset `tiles[]`, object `rotation`, layer `offsetx`/`offsety` all survive), flattening group layers and dropping image layers. Embeds external tilesets by default; `--no-embed-tilesets` keeps the Tiled `source` reference instead, which `parseTiled` rejects — that output is for pipelines that resolve external tilesets themselves. |
| `flare new <name> [--template blank\|topdown\|shmup] [--package-manager bun\|npm\|pnpm]` | Thin alias that runs `npx @flare-engine/create@<this CLI's version>` with the same args — exact and scoped, so it never resolves another publisher's package. Present so `flare` is a single discoverable entrypoint. |
| `packAtlas(opts: AtlasPackerOptions): Promise<AtlasResult>` | Programmatic form of `pack-atlas`. Returns `{ jsonPath, imagePath, frames, width, height }`. |
| `convertTiled(opts: TiledConvertOptions): Promise<TiledResult>` | Programmatic form of `tiled-to-flare`. Returns `{ outPath, layers, tilesets, map }` — `layers`/`tilesets`/`map` are Tiled-shaped (`TiledLayer`, `TiledTileset`, `TiledMap`), not a separate published format. |
| `AtlasPackerOptions` / `TiledConvertOptions` | Exported TS types mirroring the CLI flags. |
| `TiledMap` / `TiledLayer` (`TiledTileLayer` \| `TiledObjectLayer`) / `TiledTileset` / `TiledObject` / `TiledTile` / `TiledProperty` | Exported TS types for `TiledResult`'s Tiled-shaped output. |

**Implementation notes:**

- Node 20+, `sharp` for image work, `commander` for arg parsing. No React Native peer dep, no runtime Flare deps.
- `bin` entry in `package.json` exposes `flare`. Commands dispatch on first positional.
- Integration tests write into tmp dirs (`node:fs/promises` + `os.tmpdir()`) and assert on produced files.
- Excluded from the gzip-size CI job (tooling, not runtime). Tracked by install-tarball size instead.

---

### `@flare-engine/create` (Node-only)

**Responsibility.** One-shot scaffolder invoked via `npm create @flare-engine <name>` (npm, pnpm and yarn map a bare `@scope` to `@scope/create`; bun users run `bunx @flare-engine/create <name>`). Produces a runnable Expo + Flare app with a minimal scene + HUD in under 5 minutes on a clean machine (build-plan §11.8 "Done when"). Scoped, and published with the rest of the lockstep set, since [ADR-0007](adr-0007-scaffolder-is-flare-engine-create.md): the unscoped `create-flare-app` it was developed under belongs to an unrelated npm package.

| API | Description |
| --- | --- |
| `flare-create <name> [--template blank\|topdown\|shmup] [--package-manager bun\|npm\|pnpm] [--skip-install]` | Copies the selected template into `<name>/`, rewrites `package.json` name, runs the detected package manager's install unless `--skip-install`, then prints the next step as `<pm> run android` (and `run ios`) using the detected package manager. |
| `scaffoldApp(opts)` | Programmatic form. `opts`: `{ name, template?, packageManager?, skipInstall?, targetDir?, templatesDir?, flareVersion? }`; resolves to `{ targetDir, template, packageManager, installed }`. |
| Template `blank` | Empty scene, single sprite, `GameView` wired via `@flare-engine/react`. Smallest starting point. |
| Template `topdown` | Player with analog joystick movement, tilemap + tile-collision + camera follow. Exercises `tilemap` + `physics` + `input` + `ecs`. |
| Template `shmup` | Auto-fire player, enemy spawner, HUD score — minimum vertical-slice shmup. Exercises `ecs` + `render` in a React- and Skia-free `src/logic.ts` tested headless under `bun test` (tag components via `defineComponent`, `createMovementSystem`, `createBoundsCullSystem`, pooled `Position` objects, queries registered once at setup), with `engine` + `react` in the `src/App.tsx` shell. For full-scope showcases, see [flareengine.dev](https://flareengine.dev). |
| `TemplateManifest` | Exported type: `{ id, displayName, description, engines, postInstall? }`. Declared per template so contributor-authored templates can plug in identically. |

**Implementation notes:**

- Lives at `packages/create`, versioned in lockstep and published `restricted` until the flip like every other package.
- Templates ship inside this package as `templates/<id>/`. Copy is a plain recursive FS copy with a small set of token replacements (`{{APP_NAME}}`, `{{FLARE_VERSION}}`, `{{TEMPLATE_ID}}`).
- Package-manager detection: explicit `--package-manager` > `npm_config_user_agent` > fallback `bun`.
- `flare new` in `@flare-engine/cli` shells out to this package's binary; the two CLIs never import each other.
- CI smoke test creates one app per template and runs `bun install && bun run typecheck` on each; failure blocks release.

---

### `@flare-engine/devtools` (tree-shaken in prod)

**Responsibility.** 0.1.0 partial slice per build-plan §11.10: entity inspector, time scrub, pause/step. Web surface is a floating panel; native surface is a minimal HUD overlay. Zero overhead when the provider is not mounted — mirrors the tree-shake pattern from `@flare-engine/debug`. Full devtools parity (network inspector, profiler flamegraph, asset inspector) deferred post-launch.

| API | Description |
| --- | --- |
| `DevtoolsProvider` | React context. Subscribes to a `World` + `GameLoop`, owns the snapshot ring buffer, exposes controls via context. Props: `{ world, loop, config? }`. |
| `<DevtoolsPanel />` | Web-only full panel. Entity tree, component inspector, time controls. No-op on native. |
| `<DevtoolsHUD />` | Native-only compact overlay. Tap entity → inspector sheet. Pause/step/scrub buttons. No-op on web. |
| `useEntityInspector()` | Hook returning `{ selected, select(entity), components }`. Reads from World; never mutates. |
| `useTimeScrub()` / `TimeScrubber` | Hook + imperative controller. `.rewind(frames)` restores a snapshot from the ring buffer; `.resume()` clears the scrub state. |
| `createSnapshotRingBuffer(size, source)` | Pre-allocated ring buffer of snapshots. `source` is `World.serialize` by default, or a user-supplied callback for consumers without ecs integration. |
| `DevtoolsConfig` | `{ ringSize?: number = 120, captureInterval?: number = 1, enabledOnNative?: boolean = true }`. With `enabledOnNative: false` on a native platform, `<DevtoolsHUD />` renders nothing and the provider captures no snapshots; ignored on web. |
| `DevtoolsContextValue.enabled` | `enabled?: boolean`, set by `DevtoolsProvider`. False only when the platform is native and the config sets `enabledOnNative: false`; absent means enabled. |
| `isDevMode()` | Returns `true` when the Metro/bundler `__DEV__` constant is defined and truthy. Safe to call anywhere — uses `typeof __DEV__` (no reference error on undeclared identifier). **Note:** `isDevMode()` is NOT constant-folded by Metro like a bare `__DEV__` reference; use bare `__DEV__` where dead-code elimination matters. Use `isDevMode()` where you need a callable function (e.g. passing to a config object, conditional import guard, test stub). |

**Implementation notes:**

- Peer deps: `react` (`>=19`), `react-native` (`>=0.79`). Hard deps: `@flare-engine/core`, `@flare-engine/ecs` only.
- Tree-shaken via `__DEV__` guard in the package entry so production bundles drop the whole module when providers aren't mounted.
- Ring buffer pre-allocates snapshot objects at construction and reuses them in place — no per-frame allocation.
- Snapshot source is pluggable: defaults to `World.serialize()` if available, falls back to user callback. API may firm up post-launch.
- Tests: logic unit tests (ring buffer wrap/rewind, snapshot diff), plus one React Testing Library smoke test on `DevtoolsPanel`.
- `isDevMode` uses `declare const __DEV__: boolean | undefined` so TypeScript accepts the global without `@ts-ignore`. The `declare` is file-scoped (not ambient-global) — callers on other runtimes (Vite, Jest) set `globalThis.__DEV__` instead.

---

## Platform Integrations (Tier-2)

No single `LAYER_MAP` tier — `leaderboards`/`achievements`/`iap`/`analytics`/`iap-revenuecat`/`ui-shop` are 3.5, `haptics` is 2.5. See [architecture.md](architecture.md#layer-diagram).

Each package ships the provider interface + a default `Noop*Provider` + a React context + a `use*()` hook + payload types. Each package now **also** ships a local/in-memory provider (plus a storage/console variant where useful) so games can test and develop against real semantics without a platform SDK. **Concrete PLATFORM adapters** (Game Center, Google Play Games, Steam, PostHog, Amplitude, Segment, Firebase, App Store StoreKit, Google Play Billing) are **post-launch** — consumers wire their own adapter at the app boundary until then. IAP is the exception: it additionally ships a concrete RevenueCat adapter today (`@flare-engine/iap-revenuecat`).

---

### `@flare-engine/leaderboards`

**Responsibility.** Leaderboard submission + query interface, plus an in-memory provider for tests and dev. Consumer-supplied adapter at 0.1.0; platform adapters (Game Center, Google Play Games, Steam) are post-launch.

| API | Description |
| --- | --- |
| `LeaderboardsProvider` | Interface: `submitScore(id, score, meta?)`, `getTopN(id, n)`, `getPlayerRank(id)`. All async, return typed promises. |
| `NoopLeaderboardsProvider` | Default export. Returns empty arrays / `null` rank. Resolves submissions silently. |
| `createMemoryLeaderboards(opts?)` | In-memory `LeaderboardsProvider` for tests/dev. Submissions record under a single local player (`opts.playerId` default `'local'` / `opts.displayName` default `'Player'`); `opts.seed` pre-populates competitor rows per board. `submitScore` keeps the local player's **best** (max) score — a strictly higher score replaces score + meta, a lower-or-equal one is ignored. Ranking is DESCENDING by score, ties broken by ascending insertion order, with sequential 1-based ranks (no shared ranks). `getTopN` returns up to `n` entries (`n <= 0` or unknown board → `[]`); `getPlayerRank` returns the local player's rank or `null` when absent. |
| `SeedScore` / `MemoryLeaderboardsOptions` | `SeedScore`: `{ playerId, displayName, score, meta? }` — a pre-seeded competitor row. `MemoryLeaderboardsOptions`: `{ playerId?, displayName?, seed? }` where `seed` is `Readonly<Record<LeaderboardId, readonly SeedScore[]>>`. `createMemoryLeaderboards` returns a plain `LeaderboardsProvider` — no separate `MemoryLeaderboards` type. |
| `LeaderboardsContext` / `useLeaderboards()` | React context + hook. `useLeaderboards()` returns the provider or throws if unmounted. |
| `ScoreEntry` / `LeaderboardId` | Payload + ID types. `ScoreEntry`: `{ playerId, displayName, score, rank, meta? }`. |

**Implementation notes:**

- No runtime deps beyond `@flare-engine/events`. React peer dep only for the context + hook.
- The in-memory board grows unbounded (no eviction) — it exists for tests and local dev, not production leaderboard storage.
- Interface is intentionally minimal — pagination, time-window filters, and friends-only queries land alongside concrete platform adapters post-launch.

---

### `@flare-engine/achievements`

**Responsibility.** Achievement unlock + query interface, plus in-memory and storage-backed providers. Consumer-supplied adapter at 0.1.0; platform adapters (Game Center, Google Play Games, Steam) are post-launch.

| API | Description |
| --- | --- |
| `AchievementsProvider` | Interface: `unlock(id, progress?)`, `getState(id)`, `getAll()`. All async. Partial progress (0–1) supported; adapters clamp and persist. |
| `NoopAchievementsProvider` | Default export. Returns `{ unlocked: false, progress: 0 }` for any id. |
| `createMemoryAchievements(opts?)` | In-memory `AchievementsProvider`. Contract: progress is clamped to `[0, 1]` and **monotonic** — a requested value `<=` the stored value is ignored (never decreases; non-finite → `0`). `unlock(id)` with no progress = full unlock (target `1`). Unlock **latches**: reaching `1` sets `unlocked: true` and stamps `unlockedAt` once via the injected `now` (default `() => Date.now()`); re-unlocking is a no-op that keeps the original `unlockedAt`. `getState` returns `{ id, unlocked: false, progress: 0 }` for untracked ids; `getAll` returns tracked states in insertion order. |
| `createStorageAchievements(store, opts?)` | Same contract as the memory provider, persisted through a structural `AchievementsStore`. Hydrates lazily from `store.get(key)` on first call (JSON array of `AchievementState`; parse error or non-array → empty; default key `'flare.achievements'`; a rejected `store.get` rejects that call and the next call retries — nothing is written until a read succeeds), persists via `store.set` after every mutation, and serializes writes through a single chained tail promise so concurrent unlocks can't lose an update. |
| `AchievementsStore` | Structural storage injection: `{ get(key): Promise<string \| null>; set(key, value): Promise<void> }`. |
| `MemoryAchievementsOptions` / `StorageAchievementsOptions` | `MemoryAchievementsOptions`: `{ now? }`. `StorageAchievementsOptions extends MemoryAchievementsOptions`: adds `{ key? }` (storage key, default `'flare.achievements'`). |
| `AchievementsContext` / `useAchievements()` | React context + hook. |
| `AchievementId` / `AchievementState` | Payload types. `AchievementState`: `{ id, unlocked, progress, unlockedAt? }`. |

**Implementation notes:**

- No runtime deps beyond `@flare-engine/events`. React peer dep only.
- `unlock()` is idempotent by contract — the memory/storage providers enforce this via the monotonic + latch rules; the interface does not enforce it at the type level.
- `AchievementsStore` is structural injection — the storage provider adds no dependency and works with any `{ get, set }` (AsyncStorage, MMKV wrapper, `localStorage` shim, etc.).

---

### `@flare-engine/iap`

**Responsibility.** In-app purchase interface. A concrete RevenueCat adapter ships today (`@flare-engine/iap-revenuecat`, below); App Store StoreKit and Google Play Billing adapters are post-launch.

| API | Description |
| --- | --- |
| `IAPProvider` | Interface: `getProducts(ids[])`, `purchase(id)`, `restore()`, `onTransaction(cb)`. Purchase + restore return `Promise<PurchaseResult>`. `onTransaction` returns an unsubscribe function. |
| `NoopIAPProvider` | Default export. `getProducts` → `[]`, `purchase` → `{ status: 'cancelled' }`, `restore` → `[]`, `onTransaction` → no-op unsubscribe. |
| `IAPContext` / `useIAP()` | React context + hook. |
| `Product` / `Transaction` / `PurchaseResult` | Payload types. `PurchaseResult`: `{ status: 'purchased'\|'cancelled'\|'failed', transaction?, error? }`. |
| `ContentSpec` | `{ requiresEntitlement?: string }`. Minimal shape for paywalled content (zones, levels, cosmetics, DLC). |
| `canAccessContent(spec, entitlements)` | Pure boolean gate. Returns `true` when `spec.requiresEntitlement` is `undefined` (left out, or set to `undefined`), else `entitlements.isEntitled(spec.requiresEntitlement)`. An empty string counts as a key: `''` is checked against the store like any other, so the content is locked unless `''` itself was granted. |
| `ProductCatalog` / `CatalogEntry` / `EntitlementKey` | Catalog binding: each `CatalogEntry` is `{ productId, entitlements: EntitlementKey[] }`. The catalog is a `Map<ProductId, CatalogEntry>` returned from `createProductCatalog(entries)`. |
| `createProductCatalog(entries)` / `getCatalogEntry(catalog, id)` / `getGrantsForProduct(catalog, id)` | Pure helpers. `getGrantsForProduct` returns the entitlement-key list a successful purchase would grant. |
| `EntitlementStore` / `createEntitlementStore(catalog, options?)` | Reactive set of granted `EntitlementKey`s bound to a `ProductCatalog` at construction. Methods: `isEntitled(key)` (zero-alloc hot path), `grant(key)`, `grantProduct(productId)` (grants every key the catalog maps to `productId`; unknown products are ignored), `revoke(key)`, `snapshot()` → a fresh sorted `readonly EntitlementKey[]`, `restoreOnBoot(provider)` → `Promise<void>` (calls `provider.restore()` and grants purchased results), `attachProvider(provider)` → `Unsubscribe` (auto-grants streamed transactions). `onChange: Signal<void>` fires on grant/revoke. `EntitlementStoreOptions` = `{ initial?: readonly EntitlementKey[] }` for hydration from save. |

**Implementation notes:**

- No runtime deps beyond `@flare-engine/events`. React peer dep only.
- Receipt validation is adapter-local — the interface does not expose receipt bytes at 0.1.0; may extend post-launch.
- `Product.priceMicros` is in **micros** — millionths of one unit of `currency` (e.g. $0.99 → `990000`); may be `null` when the store doesn't report a numeric price.
- The package ships **more than the bare interface**: catalog binding (`ProductCatalog` + helpers), entitlement reactivity (`EntitlementStore`), and content gating (`ContentSpec` + `canAccessContent`) are all part of the 0.1.0 surface so games can wire paywalls without writing the same plumbing per app.

---

### `@flare-engine/iap-revenuecat` (RevenueCat adapter)

**Responsibility.** Concrete `IAPProvider` implementation wrapping `react-native-purchases`. The app passes API keys (iOS + Android) and an optional `appUserId`; the package handles SDK configuration, `getProducts`, `purchase`, `restore`, and customer-info listener subscription. The SDK is loaded via lazy `await import()` so the package is safe to include in builds that run on platforms without the native module installed (e.g., web bundles).

| API | Description |
| --- | --- |
| `createRevenueCatProvider(config)` | Factory. Returns an `IAPProvider` backed by RevenueCat. Lazily configures the SDK on first call to `getProducts` or `purchase`. |
| `RevenueCatConfig` | Config type: `{ apiKeyIos, apiKeyAndroid, appUserId? }`. |
| `RevenueCatPurchasesModule` | Minimal interface for the `react-native-purchases` SDK surface the adapter uses. Declared here so the package does not hard-depend on the SDK's own type package. |
| `RevenueCatStoreProduct` / `RevenueCatCustomerInfo` / `RevenueCatEntitlement` / `RevenueCatNonSubscriptionTransaction` | The SDK payload shapes `RevenueCatPurchasesModule` exchanges: the product list, the customer info `purchaseStoreProduct` and `restorePurchases` return, and its entitlement and non-subscription-transaction entries. Exported so a host can type a fake module. |

**Implementation notes:**

- Peer dep: `react-native-purchases >=8`. Does not list it as a hard dep — keeps the package safe to install in web-only projects.
- Lazy `await import('react-native-purchases')` pattern: SDK is never in the synchronous module graph.
- No-throw contract on `purchase` and `restore` — all paths return a `PurchaseResult` (status `'purchased' | 'cancelled' | 'failed'`) rather than rejecting.
- Fully mock-testable via `bun:test` `mock.module('react-native-purchases', ...)` without any native module.

---

### `@flare-engine/ui-shop` (smart shop primitives)

**Responsibility.** Reusable React Native shop UI primitives. Three components: `ShopScreen` (smart, fetches products + tracks entitlements), `PaywallModal` (single-product soft-dismissible modal), and `RestorePurchasesButton` (one-tap restore + entitlement re-grant). Apps pass catalog data and localized copy via props; the engine handles the purchase loop, loading states, error banners, and entitlement reactivity. No i18n framework dependency — all text goes through a host-supplied `LocalizeFn`.

| API | Description |
| --- | --- |
| `<ShopScreen>` | Smart component. Reads `IAPContext` via `useIAP()`. Fetches products on mount; splits them into owned / available sections based on `EntitlementStore`. Calls `entitlementStore.grantProduct(id)` on confirmed purchase. |
| `ShopScreenProps` | `{ catalog, entitlementStore, copy, strings, localize, onPurchase?, onError? }`. |
| `<PaywallModal>` | Soft-dismissible single-product modal. `visible` owned by parent — modal never hides itself except on successful purchase. Calls `entitlementStore.grantProduct(productId)` + `onPurchased` + `onDismiss` on success. |
| `PaywallModalProps` | `{ visible, productId, entitlementStore, strings, localize, onDismiss, onPurchased?, onError? }`. |
| `<RestorePurchasesButton>` | Calls `provider.restore()` and `entitlementStore.grantProduct` for each purchased result. Shows success / empty / error banner inline. |
| `RestorePurchasesButtonProps` | `{ entitlementStore, strings, localize, onComplete?, onError? }`. |
| `ShopItemCopy` | Per-product copy bag: `{ titleKey, descriptionKey, ctaKey, ownedLabelKey }`. Keys passed to `localize`. |
| `ShopPanelStrings` | Panel-level string keys: `headingKey`, `emptyKey`, `loadingKey`, `errorKey`, `ownedSectionKey`, `availableSectionKey`. |
| `PaywallStrings` | `{ headingKey, bodyKey, ctaKey, dismissKey, loadingKey, errorKey }`. |
| `RestoreStrings` | `{ ctaKey, loadingKey, successKey, emptyKey, errorKey }`. |
| `LocalizeFn` | `(key: string) => string`. Host supplies the translation lookup; engine never imports an i18n library. |

**Implementation notes:**

- Deps: `@flare-engine/iap` (interface + catalog + entitlements), `@flare-engine/ui` (Panel / Button / Label / Modal primitives), `@flare-engine/events` (Signal via EntitlementStore.onChange).
- Peer deps: `react >=19`, `react-native >=0.79`.
- `EntitlementStore.onChange` subscription drives re-render after purchase; no manual `getProducts` refresh is needed.
- Localizer-as-prop pattern keeps all text in the app layer — engine emits zero strings.
- `PaywallModal` does not toggle `visible` itself. Parent-owns-visibility avoids double-close races with navigation stacks.

---

### `@flare-engine/analytics`

**Responsibility.** Event tracking interface, plus in-memory and console providers. Consumer-supplied adapter at 0.1.0; platform adapters (PostHog, Amplitude, Segment, Firebase Analytics) are post-launch.

| API | Description |
| --- | --- |
| `AnalyticsProvider` | Interface: `track(event, props?)`, `identify(userId, traits?)`, `screen(name, props?)`, `flush()`. All return `Promise<void>`. |
| `NoopAnalyticsProvider` | Default export. Resolves immediately; retains nothing. |
| `createMemoryAnalytics(opts?)` | In-memory provider backed by a bounded ring buffer. Records the matching `AnalyticsEvent` for each call (drop-oldest once length exceeds `capacity = Math.max(1, opts.capacity ?? 256)`); timestamps from injected `now` (default `() => Date.now()`). Returns `MemoryAnalytics` — an `AnalyticsProvider` plus `getEvents(): readonly AnalyticsEvent[]` (defensive copy, oldest → newest) and `clear()`. `flush()` is a no-op. |
| `createConsoleAnalytics(opts?)` | Provider that builds the same `AnalyticsEvent` and logs it via the injected `log` (default `console.log`) as `log('[analytics]', event)`. `flush()` is a no-op. |
| `MemoryAnalyticsOptions` / `ConsoleAnalyticsOptions` | `MemoryAnalyticsOptions`: `{ capacity?, now? }`. `ConsoleAnalyticsOptions`: `{ log?, now? }`. |
| `AnalyticsContext` / `useAnalytics()` | React context + hook. |
| `AnalyticsEvent` / `AnalyticsContext` (type) | Payload types. `AnalyticsEvent` is a discriminated union on `type`: `{ type: 'track', name, props?, timestamp } \| { type: 'identify', userId, traits?, timestamp } \| { type: 'screen', name, props?, timestamp }`. `props`/`traits` are omitted (absent, not stored as explicit `undefined`) when the arg is not supplied. |

**Implementation notes:**

- No runtime deps beyond `@flare-engine/events`. React peer dep only.
- The in-memory ring buffer is for tests and dev capture; `getEvents()` returns a copy so callers can't mutate the internal buffer.
- Batching, sampling, and offline queueing are adapter concerns — the interface is deliberately thin so any analytics SDK can back it.

---

### `@flare-engine/haptics` (interface + injected providers)

**Responsibility.** Tactile-feedback interface for weapon / impact / bomb feel, with concrete providers wired at the app boundary via **injection** — no `expo-haptics` or `react-native` dependency (the same adapter pattern as `@flare-engine/iap-revenuecat`). Ships an Expo Haptics adapter, a Web Vibration adapter, and no-op fallbacks.

| API | Description |
| --- | --- |
| `HapticsProvider` | Interface: `impact(style?)`, `notification(type?)`, `selection()` (all `Promise<void>`), plus an enabled gate `isEnabled()` / `setEnabled(enabled)`. Cue methods mirror the iOS `UIFeedbackGenerator` family so any platform SDK can back it. |
| `createExpoHapticsProvider(expo, options?)` | Provider over an injected `expo-haptics` module — the structural `ExpoHapticsModule` shape `{ impactAsync, notificationAsync, selectionAsync, performAndroidHapticsAsync? }`. Maps `impact`/`notification`/`selection` onto expo's calls, forwarding the cue kind (expo's string-enum values equal `HapticImpactStyle` / `HapticNotificationType`); an omitted kind forwards `undefined` so expo applies its own default. With `options.platform === 'android'` (`ExpoHapticsOptions`; pass `Platform.OS`) and a module that has `performAndroidHapticsAsync`, cues play Android system effects instead: `selection` → `clock-tick`; `impact` `light`/`soft` → `keyboard-tap`, `medium`/omitted → `virtual-key`, `heavy`/`rigid` → `long-press`; `notification` `success`/omitted → `confirm`, `warning` → `long-press`, `error` → `reject`. An effect the module rejects falls back to the expo call for that cue and is not tried again by that provider. Starts enabled. |
| `createWebVibrationProvider(vibrate?)` | Provider over structural `navigator.vibrate` (`WebVibrate = (pattern: number \| number[]) => boolean`). Impact scales the buzz with intensity, each notification category has its own pulse pattern, selection is a short tick. Absent `vibrate` → returns the inert `NoopHapticsProvider`, so `isEnabled()` stays `false` and no feature-detect is needed. Otherwise starts enabled. |
| `NoopHapticsProvider` | Immutable default. Cues resolve immediately and fire nothing; `isEnabled()` returns `false` and `setEnabled` is inert by design (hard "off" default + the `HapticsContext` default value). |
| `createNoopHapticsProvider(enabled?)` | Stateful no-op: cues never fire, but `setEnabled` / `isEnabled` track real state so a consumer's haptics toggle is unit-testable without a native backend. Each call is an independent instance; defaults to disabled. |
| `HapticsContext` / `useHaptics()` | React context (defaults to `NoopHapticsProvider`) + hook. |
| `HapticImpactStyle` / `HapticNotificationType` | Payload types. `HapticImpactStyle`: `'light' \| 'medium' \| 'heavy' \| 'soft' \| 'rigid'`. `HapticNotificationType`: `'success' \| 'warning' \| 'error'`. |
| `ExpoHapticsModule` / `ExpoHapticsOptions` / `WebVibrate` | Structural injection types for the two adapters (declared here so the package depends on neither SDK), and the Expo adapter's options (`{ platform?: string }`). |

**Implementation notes:**

- No runtime deps. React peer dep only for the context + hook; the providers are framework-agnostic.
- Providers are built on one internal gate helper, so a custom backend (native `Vibration`, a Core Haptics bridge) forwards its cues and never re-implements the enabled logic.
- The enabled gate lets the user's haptics setting and the reduced-motion gate (`@flare-engine/a11y`) live in one place instead of at every call site — when disabled, cue methods are no-ops.

---

## Layer 2: Shapes (procedural primitives)

### `@flare-engine/shapes`

Procedural 2D shape primitives for Skia — a `ShapeSpec` vocabulary of 12 named atomic shapes plus an SVG `path` escape hatch, composable for shape-first game prototyping (compose ships / enemies / pickups from primitives, swap in sprite art once mechanics lock). Runtime deps are `@flare-engine/math` and `@flare-engine/assets` (the sheet and image types and the row packer the atlas bake uses). `@shopify/react-native-skia` is an **optional peer** the package never imports, in its code or its published types: the `Skia`, canvas and paint handles are injected and typed structurally. On web the injected `Skia` handle is `createWebShapeSkia(kit)` from `@flare-engine/render-web`; a raw CanvasKit instance does not have the `Skia.Path.Make()` / numeric `paint.setStyle` surface `drawShape` calls. **The web is bake-only:** that handle's only canvas is the offscreen one behind `Surface.Make`, so the per-frame path there is `bakeShapeAtlas` once, then `drawBakedShape`.

| API | Description |
| --- | --- |
| `ShapeSpec` (union) | Discriminated on `kind`: `circle`, `rect`, `triangle`, `ngon`, `star`, `ring`, `polyline`, `gradient-rect`, `arc`, `annulus`, `trapezoid`, `path`, `ship`. Every member extends `BaseSpec` = `{ fill?, stroke?, strokeWidth?, ox?, oy?, rot?, glow? }` — colors are 32-bit ARGB ints, `ox`/`oy` are local offsets, `rot` is local radians, and `glow` is a `GlowSpec`. The `'friendly'` and `'hazard'` strings `glow` also took before 0.5.0 are removed ([ADR-0012](adr-0012-0-5-0-breaking-set.md)): `'friendly'` becomes `{ color: friendlyGlowArgb(), width: 3 }` (the same pixels), `'hazard'` becomes `{ color: hazardGlowArgb(), width: 1 }` (one ring instead of two, its inner edge 2.5 px outside the radius instead of 0.75 px; `applyHazardGlow` still draws the two rings imperatively). |
| `GlowSpec` | `{ color: number, width: number }` — a themed glow ring: one `width` px stroke in `color` (ARGB) whose inner edge sits 2.5 px outside `singleShapeRadius(spec)`, so `{ color: friendlyGlowArgb(), width: 3 }` paints exactly what `applyFriendlyGlow` paints. A non-finite or negative `width` paints no ring and adds no bounds reach. |
| `PathSpec` | `{ kind: 'path', d: string, boundsR: number }` — `d` is an SVG path-data string parsed by `Skia.Path.MakeFromSVGString` (Figma / Inkscape syntax). A malformed `d` is silently skipped (no throw). `boundsR` is the required bounding-radius hint for atlas tile sizing. |
| `ShipSpec` / `SquareSpec` | Composite: `{ kind: 'ship', hull: ShapeSpec, weapons: readonly RectSpec[], engine: SquareSpec }`. `SquareSpec` (`{ kind: 'square', size }`) is used **only** as `ShipSpec.engine`, not as a flat `ShapeSpec` member. (Generalizing the `ship`/`hull` vocabulary to a genre-neutral surface is a post-launch API item, not a docs edit.) |
| `drawShape(Skia, canvas, paint, spec, x, y, rot)` | Dispatcher. `Skia` is a `ShapeDrawSkia`, `canvas` a `ShapeAtlasCanvas`, `paint` a `ShapeAtlasPaint`; react-native-skia's `Skia`, `SkCanvas` and `SkPaint` are assignable to them. Draws `spec` at `(x + spec.ox, y + spec.oy)` rotated by `rot + spec.rot`, reusing the caller-owned `paint`; emits the glow ring (when `spec.glow` is set) behind the body. The seven kinds that build a path (`triangle`, `ngon`, `star`, `polyline`, `arc`, a partial `annulus`, `trapezoid`) build it on `Skia.PathBuilder.Make()` and draw its `detach()` result when the handle has a `PathBuilder` (react-native-skia 2.6+, and required from 2.14, whose paths are immutable); otherwise they call the mutators on `Skia.Path.Make()`. Allocation-free per call except where Skia itself allocates path objects. |
| `argbTo(out: Float32Array, argb: number)` | Unpacks a 32-bit ARGB int into a length-4 `Float32Array` `[r, g, b, a]` (0–1) for Skia paints — zero-alloc into the caller's buffer. Same as `argbToFloat4Into` from `@flare-engine/math`, which it calls. |
| `friendlyGlowArgb()` / `hazardGlowArgb()` | The two glow ARGB constants (`#6FA66B` @ α≈0.25; `#E84B2A` @ α≈0.6). |
| `applyFriendlyGlow(canvas, paint, cx, cy, r)` / `applyHazardGlow(…)` / `applyGlow(canvas, paint, cx, cy, r, color, width)` | Draw the glow rings directly, for custom compositing; `drawShape` paints a `glow` through `applyGlow`. `applyFriendlyGlow` paints one 3 px ring centred at `r + 4` in `friendlyGlowArgb()`, `applyHazardGlow` two 0.5 px rings at `r + 1` and `r + 2` in `hazardGlowArgb()`. `canvas` is a `ShapeAtlasCanvas` and `paint` a `ShapeAtlasPaint`, as for `drawShape`. `applyGlow` is the `GlowSpec` ring: one `width` px stroke in `color` centred at `r + 2.5 + width / 2`; it paints nothing for a non-finite or negative `width`. |
| `singleShapeRadius(spec)` / `shapeBoundsRadius(specs)` | Bounding-radius helpers — `singleShapeRadius` for one spec (glow sizing + atlas tiles), `shapeBoundsRadius` for the max over a `readonly ShapeSpec[]` composite; the latter adds a stroke-width margin where a stroke is actually painted and the full extent of a `glow` ring (+2.5 + `width`) on top of the base `+2`, so an atlas tile sized from it fully contains what `drawShape` paints. |
| `shapeBoundsBox(specs)` / `shapeBoundsBoxInto(specs, out)` | Per-axis sibling of `shapeBoundsRadius` for hitboxes — a `ShapeBoundsBox` `{ minX, minY, maxX, maxY }` in the composition-local frame (the frame `ox`/`oy` live in): the union of every spec's extents at its offset, each widened by the same `+2` + stroke + glow margin the radius adds. Exact for unrotated geometry (`triangle`/`ngon`/`star`/`polyline` from their vertices; a `ship` unions its hull, weapons and engine); a spec with a non-zero `rot` falls back to its radial reach, so the box never exceeds the radius on any axis. Empty `specs` give all zeros (no 4-unit floor). `…Into` writes the caller's box and allocates nothing. |
| `bakeShapeAtlas(Skia, specs, scale, options?)` | Rasterizes `specs` (a `readonly ShapeSpec[]`) once into one image and returns a `ShapeAtlas`. `scale` is the **explicit raster scale**, in atlas pixels per spec unit: the bake cannot see the device scale, so pass what one spec unit covers on screen (pixel density × camera zoom × the usual instance scale). Each distinct spec object is drawn by `drawShape` with its own fill, stroke and glow colours into a cell sized from `shapeBoundsBoxInto` × `scale`, rounded up; cells are row-packed by `packAtlasRows` from `@flare-engine/assets`. A spec object that appears twice shares one cell (identity, not structural equality). `options` = `ShapeAtlasOptions` `{ maxWidth?: number, padding?: number }`: the atlas width at which cells wrap (default 2048) and the transparent gap between cells against sampling bleed (default 2 px). Throws if `scale` is not a positive finite number or `Skia.Surface.Make` returns `null`. The surface is disposed after the snapshot when it has a `dispose()`. Not a per-frame call. |
| `SHAPE_ATLAS_MAX_CELL` | `2048` — the longest side a cell may have, in atlas pixels. A cell that would exceed it is **not** an error: that cell alone is rasterized at a lower scale so its longer side is exactly 2048 px (`cell.scale < atlas.scale`). It draws at the same size as an uncapped cell, only softer. The cap is per cell; the atlas itself may be taller than 2048 px, since rows stack without limit. |
| `ShapeAtlas` | `{ image, sheet, width, height, scale, cells, specs, maxWidth, padding }`, all readonly. `image` + `sheet` are the pair `SpriteBatch` draws (`sheet.frames` has one frame per distinct spec, named `'0'`, `'1'`, … by frame index). `scale` is the raster scale passed in. `cells[i]` is the `ShapeAtlasCell` for `specs[i]`; `specs` is a copy of the baked list. |
| `ShapeAtlasCell` | `{ frame, anchorX, anchorY, width, height, scale }`. `frame` is the cell's `SpriteFrame` in atlas pixels; `anchorX`/`anchorY` locate the spec's origin inside the cell as fractions; `width`/`height` are the cell's size in spec units (what an instance at scale 1 covers); `scale` is the pixels-per-unit the cell was actually rasterized at. |
| `shapeAtlasNeedsRebake(atlas, scale)` | The **re-raster rule**: `true` when `scale` is below 0.75× or above 1.5× of `atlas.scale`, both ends inclusive in the keep band. Inside the band the baked pixels are drawn as they are. A `scale` that is not a positive finite number returns `false`. Allocates nothing — callable every frame. |
| `rebakeShapeAtlas(Skia, atlas, scale)` | Returns `atlas` itself (no allocation, no Skia call) while `scale` is inside the band; outside it, bakes `atlas.specs` again at `scale` with the same `maxWidth` / `padding` and returns the new atlas. Cell indices carry over exactly, and so do each spec's origin and drawn size (`anchorX * width` is always `-minX`), so instance draws need no change; a cell's `width`/`height` and fractional anchors can differ by the rounding margin of either bake. The old image is not released. |
| `drawBakedShape(batch, atlas, index, x, y, rot?, scale?, color?, alpha?)` | Queues one instance of `atlas.cells[index]` on a `ShapeBatchLike` (a `SpriteBatch`), with the spec's origin at `(x, y)`. `rot` is radians clockwise about that origin (default 0); `scale` is uniform (default 1); `color` is the optional packed-ARGB multiplier `SpriteBatch.draw` takes, applied over the baked colours; `alpha` defaults to 1. Instances of one atlas share its image, so N of them flush as one run (`Renderer.stats.drawCalls`), or one coloured and one uncoloured run when only some pass a `color`. An `index` with no cell draws nothing. Allocates nothing. |
| `ShapeDrawSkia` / `ShapeAtlasSkia` / `ShapeAtlasSurface` / `ShapeAtlasCanvas` / `ShapeAtlasPaint` | The narrow Skia surface the package is typed against. `ShapeDrawSkia` is what `drawShape` reads from the handle (`Path.Make`, `Path.MakeFromSVGString`, the optional `PathBuilder`, `XYWHRect`); `ShapeAtlasCanvas` and `ShapeAtlasPaint` are the canvas and paint calls it makes. `ShapeAtlasSkia` extends `ShapeDrawSkia` with what the bake adds: `Surface.Make(width, height)` and `Paint()`. `PathBuilder` is optional: `{ Make() }` returning a builder with `moveTo` / `lineTo` / `close` / `addArc` / `detach`. A handle without one must return a path with those four mutators from `Path.Make()`, which the type (`Make(): unknown`) does not check. react-native-skia's `Skia` is assignable to it on every supported 2.x, with or without `PathBuilder`; `createWebShapeSkia(kit)` from `@flare-engine/render-web` builds one over CanvasKit. |
| `ShapeBatchLike` | `{ draw(image, frame, dstX, dstY, dstW?, dstH?, effect?, anchorX?, anchorY?, alpha?, rotation?, stretch?, blend?, flipX?, flipY?, color?) }` — the one `SpriteBatch` method `drawBakedShape` calls, declared structurally so `shapes` does not depend on `render`. |

**Atlas bake limits:**

- **Animated specs stay on `drawShape`.** The bake is a snapshot: a spec whose parameters change per frame (an `arc` used as a cooldown sweep) would need a re-bake every frame.
- **Stroke and glow widths scale with the instance.** A baked instance is a sprite, so `scale` in `drawBakedShape`, and any zoom inside the re-raster band, scales strokes and glow rings along with the fill. A larger spec drawn by `drawShape` keeps its stroke width and its fixed glow offsets; a scaled-up baked instance does not.
- **Uniform scale and rotation only** on the batched path; non-uniform scale is the batch's per-sprite stretch path, as for any sprite.
- **Rotation is rigid.** `drawBakedShape`'s `rot` turns the whole cell about the spec origin, including each part's `ox`/`oy`. `drawShape`'s `rot` rotates each part about its own centre and leaves `ox`/`oy` unrotated, so the two differ for a rotated spec with an offset or a rotated `ship`.
- **Colours are baked in.** `color` multiplies the baked pixels; it cannot recolour one part of a multi-colour spec.

**Implementation notes:**

- Pure data + free functions — no classes. A `ShapeSpec` is a plain object; `drawShape` and `bakeShapeAtlas` are the only Skia-touching entry points and receive the `Skia` module by injection.
- Adding a new named primitive touches four places by design: the `ShapeSpec` union, a `draw.ts` branch, a `bounds.ts` branch, and tests. Arbitrary one-off shapes need no new primitive — use `{ kind: 'path', d, boundsR }`.
- `drawShape` draws immediately; `bakeShapeAtlas` is the retained path. The bake owns no state: the caller keeps the `ShapeAtlas`, decides when to call `rebakeShapeAtlas`, and drops the old image.

---

## Layer 2: Simulation (continuous-time dynamics)

### `@flare-engine/simulation`

Continuous-time physical dynamics: n-body gravity with Plummer softening, velocity-Verlet / leapfrog integrators, wave-packet ripple pools, a diffuse/decay scalar field, and Jones-model agent stigmergy. Zero DOM imports — allocation-free hot paths. Depends on `@flare-engine/math` (deterministic `SeededRNG` for the agent model); n-body / integrators / ripples remain dep-free.

#### N-body

| API | Description |
| --- | --- |
| `createNBodySystem(capacity)` | Returns `NBodySystem` backed by pre-allocated SoA Float32Arrays (zero alloc after construction). |
| `NBodySystem` | Interface: `capacity`, `count`, `px/py/vx/vy/mass/tag: Float32Array` (SoA state). Methods: `add(x,y,vx,vy,m,tag?)→index\|-1`, `step(dt,g,softening,gr?,rs?)`, `totalEnergy(g,softening,gr?,rs?)`, `centerOfMass(out)`, `translate(dx,dy)`, `absorb(into,victim)`, `closestPair(out)`, `maxMass()`. |
| `ClosestPair` | `{ i: number; j: number; sep: number }` — out-param for `closestPair`. |

`step` uses velocity-Verlet with Plummer softening (`∝ 1/(r²+ε²)^{3/2}`). Pass `gr>0` for a post-Newtonian 1/r⁴ precession pull on bodies i≥1 toward body 0 (rosette orbits); `rs` is the GR length scale. `totalEnergy` includes the conservative GR potential so energy-bounded tests remain honest when `gr>0`. `absorb` is momentum- and mass-conserving inelastic coalescence with swap-remove (zero alloc). `primed` caches a(t) across steps — adding a body invalidates the cache.

#### Integrators

| API | Description |
| --- | --- |
| `AccelFn` | `(count, px, py, vx, vy, ax, ay) => void` — fills `ax[i]/ay[i]` for i in [0,count). Caller owns all arrays. |
| `leapfrogInto(count, px, py, vx, vy, dt, accel, ax, ay)` | Kick-drift-kick leapfrog (velocity-Verlet-equivalent). Symplectic → bounded energy for conservative forces. Evals `accel` TWICE per step. `ax/ay` are caller scratch. Zero-alloc. |
| `verletStep(count, px, py, vx, vy, dt, accel, ax, ay, axPrev, ayPrev)` | Velocity-Verlet with cached a(t). On entry `ax/ay` hold a(t); on return they hold a(t+dt) for chaining. ONE accel eval per step. `axPrev/ayPrev` are caller scratch. Zero-alloc. |

`leapfrogInto` is self-contained (no external a(t) cache). `verletStep` is the scheme used internally by `NBodySystem.step` — callers prime `ax/ay` once before the first step then chain calls.

#### Wave-packet pool

| API | Description |
| --- | --- |
| `createRipplePool(capacity)` | Returns `RipplePool` backed by pre-allocated Fixed arrays (zero alloc after construction). |
| `RipplePool` | Interface: `capacity`, `count`. Methods: `emit(x,y,now,amp,speed,wavelength,life)`, `heightAt(x,y,now)→number`, `prune(now)`, `clear()`. |

Each wavefront is an analytic Gaussian-enveloped wave packet (not a raw PDE): unconditionally stable, controllable bandwidth, exact spatial localization. `heightAt` sums contributions from all live fronts; `prune` retires fronts whose `age > life × 5`. `emit` overwrites the oldest slot when all capacity slots are active (never overflows). Spreading attenuation ≈ 1/√r via `ATTEN=320` px scale.

#### Scalar field

| API | Description |
| --- | --- |
| `createScalarField(width, height, cell, edge?)` | Returns `ScalarField` backed by two ping-pong `Float32Array`s (zero alloc after construction). `edge` = `'toroidal'` (default, wrapping — tiling fields) or `'clamp'` (edge-clamped — bounded playfields). |
| `ScalarField` | `w/h/cols/rows/cell`; `sample(x,y)` bilinear; `gradient(x,y,out)` central-difference ∇; `deposit(x,y,amount)` additive splat; `erode(x,y,radiusPx,mul)` radial multiply; `step(diffuseRate,decayRate,maxVal)`; `meanValue(stride)`; `maxValue(stride)`; `localMean(x,y,radiusPx)` disc mean; `toRGBA(out,norm,low,mid,hi,knot)`; `resize(w,h)`. |

`step` runs a separable 3×3 box-blur diffuse (ping-pong, lerped by `diffuseRate`) then multiplicative `decayRate`, clamping every cell to `maxVal` (`Infinity` = no clamp — the runaway-source stability guard). Pure diffuse (`decayRate=1`) conserves total mass. `gradient` writes the field slope into `out` — read its negation for chemotaxis / obstacle steering (build a second field as an occupancy map and follow `−gradient`). `toRGBA` packs a palette-binned low→mid→hi→knot ramp with brightness folded into rgb so dim cells add nothing under additive blend.

#### Agent stigmergy

| API | Description |
| --- | --- |
| `createStigmergy(field, config, rng)` | Returns `AgentField`: SoA agents that sense a `ScalarField`, turn (Jones 2010), move + deposit — the engine's first emergent-AI primitive. `rng` is a `SeededRNG` → fully deterministic. |
| `AgentField` | `count`, `px/py/heading: Float32Array` (SoA); `update()` (one sense→rotate→move+wrap→deposit step); `forEachAgent(cb,stride?)`; `resize(w,h)`. |
| `StigmergyConfig` | `{ count, sensorAngle, sensorDist, rotateAngle, stepSize, depositAmount, chaos, onSense?, onMove? }`. `onSense`/`onMove` are typed per-agent hooks for caller-injected chemotaxis / repulsion — keeps nutrient sources + obstacles out of the engine core. |
| `senseAt(field,x,y,heading,offset,dist)` | Read the field at one sensor: `offset` rad off the agent heading, `dist` px ahead. |
| `decideTurn(left,center,right,rand)` | Jones turn decision → `-1 \| 0 \| 1`; `rand ∈ [0,1)` breaks the symmetric "both sides brighter" case. |

Agents are never destroyed (the network is seamless by construction — continuous decay prunes, nothing is reseeded) and wrap or clamp per the field's edge mode. `update()` advances one fixed step (`stepSize` px/step, not px/s); all randomness — initial scatter, `decideTurn` tiebreak, `chaos` heading jitter — routes through the injected `rng` so runs reproduce bit-for-bit.

**2.5D lattice boundary (settled XP7).** The `WarpLattice` in flare-engine-page's spacetime demo is two separable halves. Its **potential-summation half** (`addWells` — sum Plummer-softened point-source potentials into a signed height/force field) is a **`ScalarField` producer** and, if ever lifted, belongs here in `simulation`. Its **perspective project / unproject / pitched-camera half is presentation** and belongs in a **future render-side 2.5D helper** (see [lighting-2-5d.md](lighting-2-5d.md)), never in `simulation`; the starfield lens-deflection map is likewise presentation. Neither half ships in XP7 — no in-engine consumer exists yet; this records the split so a future lift lands in the correct package.

---

## Layer 2: Progression (meta-economy primitives)

### `@flare-engine/progression`

Consolidated meta-progression surface: geometric upgrade tracks, pity-aware weighted drop rolling, prerequisite unlock DAG, tier resolution, collectible-unlock registry, and a segmented game-day clock. Pure, zero-alloc on hot paths. Depends on `@flare-engine/math` only; no DOM/Skia/RN imports.

| API | Description |
| --- | --- |
| `createUpgradeTrack(config)` → `UpgradeTrack` | Returns an upgrade track backed by `UpgradeTrackConfig { base, growth, cap }`. Methods: `price(currentLevel)` → `number` — `round(base × growth^level)`, `Infinity` at/above cap; `canBuy(wallet, currentLevel)` — wallet sufficient and below cap; `buy(wallet, currentLevel)` → `UpgradeBuyResult { ok, wallet, level }` — pure spend, deducts price and increments level; `resolveStats<K>(base, deltas, getLevel)` → `Record<K, number>` — folds per-level deltas into a stat record via a caller-supplied level reader (unit-testable without any save dep). |
| `UpgradeTrackConfig` | `{ base: number; growth: number; cap: number }`. |
| `UpgradeBuyResult` | `{ ok: boolean; wallet: number; level: number }`. |
| `createDropTable<K>(entries)` → `DropTable<K>` | Returns a `DropTable` backed by `DropEntry<K>[] = { item: K, weight: number }[]`. The `weightAt` accessor is allocated once in the factory closure; `rollInto` is zero-alloc. |
| `DropTable<K>.rollInto(rollTable01, rollChance01, chancePerRoll, pity, thresholds, isAllowed, out)` | Zero-alloc in-place roll. Algorithm: (1) pity override — first entry whose `pity[item] + 1 >= thresholds[item]` fires unconditionally (gated by `isAllowed`); (2) if no pity fires and `rollChance01 >= chancePerRoll`, result = `'none'`; (3) otherwise `weightedIndexBy` picks from the filtered table — if `isAllowed` filters every entry the pool fizzles to `'none'`. Pity counters reset for the dropped item, advance by 1 for all others. Aliasing `out.pity` against `pity` is safe — all inputs are read before any output is written. |
| `rollDrop<K>(table, rollTable01, rollChance01, chancePerRoll, pity, thresholds, isAllowed?)` → `DropRollOut<K>` | Allocating convenience wrapper around `rollInto`. Use on cold paths and in tests. |
| `DropEntry<K>` | `{ item: K; weight: number }`. |
| `DropPity<K>` | `Record<K, number>` — per-item dry-roll counters. |
| `DropRollOut<K>` | `{ item: K \| 'none'; pity: DropPity<K> }`. |
| `createUnlockDag(nodes)` → `UnlockDag` | Returns a DAG from `DagNode[] = { id, requires: string[] }[]`. Duplicate ids throw. Methods: `isUnlocked(cleared, id)` — true when all `requires` ids are in `cleared`; `frontier(cleared)` — all nodes whose requirements are satisfied but not yet cleared (stable insertion order); `allUnlocked(cleared)` — all nodes satisfiable by `cleared`. Unknown `requires` ids are not validated — a requirement is satisfied iff it is in `cleared`. |
| `DagNode` | `{ id: string; requires: readonly string[] }`. |
| `resolveTier<T>(entries, tally)` → `T \| null` | Returns the tier value of the highest `TierEntry` whose `at` threshold is ≤ `tally`, or `null` when `tally` is below all thresholds. `entries` need not be sorted. |
| `resolveTierIndex<T>(entries, tally)` → `number` | Same logic; returns the 0-based index of the highest satisfied entry, or `-1`. |
| `TierEntry<T>` | `{ at: number; tier: T }`. |
| `createCollectibleRegistry<K>(ids, capstoneId?)` → `CollectibleRegistry<K>` | Immutable unlock-set + capstone. `ids` is the collectible set; `capstoneId` (optional) is auto-unlocked when all ids are collected. Duplicate ids throw. Methods: `unlock(id)` → new registry (idempotent; throws on unknown id; auto-fires capstone on full completion); `partition()` → `{ have: K[], missing: K[] }` (capstone excluded from both lists); `list()` → ids in insertion order. Properties: `all`, `capstoneId`, `unlocked`, `isComplete`, `isCapstone`. |
| `CollectibleRegistry<K>` | Interface (see above). Returned by `createCollectibleRegistry`. |
| `createGameClock(config, state?)` → `GameClock` | Game-day clock: 1440 game minutes per day split into ordered `GameClockSegment`s, each running at its own `secondsPerGameHour`. Validates at creation (throws `Error`): non-empty table, first `startMinute` is 0, every `startMinute` an integer in `0..1439` strictly increasing, every rate finite and `> 0`; the last segment runs to 1440. `state` restores `absoluteMinutes` (throws when negative, not finite or above `Number.MAX_SAFE_INTEGER`) and `paused` (throws when not a boolean), and re-derives the segment as the last one whose `startMinute <= minuteOfDay`. Readouts: `absoluteMinutes` (fractional game minutes since day 0 00:00, never decreases), `day` = `floor(absoluteMinutes / 1440)`, `hour` `0..23`, `minute` `0..59` integer, `segment`, `phase`, `paused`, `held`. Methods: `update(dt)` — real seconds, no-op while paused or when `dt` is not finite or `<= 0`, lands float-exactly on each boundary it crosses, throws `RangeError` when `dt` could carry `absoluteMinutes` past `Number.MAX_SAFE_INTEGER`; `advanceMinutes(n)` — game minutes, no rate, works while paused, throws `RangeError` when `n` is negative or not finite or when `absoluteMinutes + n` exceeds `Number.MAX_SAFE_INTEGER`; `skipTo(name)` — advances to the next start of that segment strictly after now, or to now when the clock sits on that start without having entered it (held on the boundary, then released); throws on unknown name; `pause()` / `resume()` — gate `update` only; `hold()` / `release()` — a held clock stops at the next boundary whose next segment changes phase and stays there (same-phase segment boundaries still cross); `serialize()` → `GameClockState` (allocates; `held` is not persisted, so a clock saved while held on a boundary restores past it, and that crossing's callbacks never fire). All four toggles are idempotent. |
| `GameClockConfig` | `{ segments: readonly GameClockSegment[]; onSegmentChange?(segment, previous); onPhaseChange?(phase, previous) }`. Callbacks fire after the state has moved — readouts inside already show the new segment/phase and the boundary time — and only when the name / phase actually differs (a `night`→`night` midnight wrap fires nothing). Segment first, then phase. A callback may read the clock and call `pause()`, `hold()` and `release()`; they take effect from the boundary just crossed, and a `pause()` stops the `update` in progress there. Advancing the clock from a callback (`update`, `advanceMinutes`, `skipTo`) is not supported: the order of later events is then unspecified, though `absoluteMinutes` still never decreases. |
| `GameClockSegment` | `{ name: string; phase: string; startMinute: number; secondsPerGameHour: number }`. Names may repeat (a night that wraps midnight is two rows). |
| `GameClockState` | `{ absoluteMinutes: number; paused: boolean }`. |

**Implementation notes:**

- `UpgradeTrack.resolveStats` uses `Math.max(0, Math.floor(getLevel(key)))` so fractional or negative levels clamp cleanly.
- `createDropTable` closes over a single `weightAt` accessor (not re-allocated per roll) and a `currentIsAllowed` binding (reassigned before each `weightedIndexBy` call). Biome `biome-ignore lint/style/noVar` comment guards the hoisted var.
- `resolveTier` / `resolveTierIndex` scan all entries to find the largest satisfied `at` — O(n), no sort required, stable for small tiers (≤10 typical).
- `CollectibleRegistry` is a persistent (copy-on-write) data structure. Each `unlock` call returns a fresh object; the input is never mutated.
- `GameClock` keeps the segment index as explicit state (derived only at creation/restore) and moves it only on boundary crossings, which is what lets a held clock sit on a boundary with the old segment. Boundaries come from a per-segment end-minute `Float64Array` precomputed at creation. `advanceMinutes` and `skipTo` compute one absolute target and compare it with each boundary, so a target equal to a boundary lands on it and crosses; a carried remainder would round on a different grid and could stop an ulp short. `update` carries real seconds (rates differ per segment), and when rounding lands it on a boundary it crosses there. A step that begins on a boundary runs the crossing check first, so a held clock stays put across repeated calls and the first advance after `release()` crosses before moving. Zero-alloc except `serialize()`.
- Not barrelled into `@flare-engine/engine` (curated, matches XP6/XP7). Publish owner-gated.

