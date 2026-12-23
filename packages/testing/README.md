# @flare-engine/testing

Deterministic test helpers for ECS games. A dev-time package by default — it is not bundled into apps unless an app opts in for the one runtime use described under [Bench harnesses](#bench-harnesses). `createFakeClock` is a deterministic `requestFrame` / `cancelFrame` replacement; `createTestWorld` wires a `World` + `GameLoop` + fake clock together; `createHeadlessContext` builds on it to stand in for the React `GameContextValue` (camera, input, assets, sheet) without React Native or Skia; `MockInputManager` extends the real `InputManager` with scriptable pointer sequences; `serializeScene` / `snapshotsEqual` enable regression-style snapshot tests.

## Install

```sh
bun add -d @flare-engine/testing
```

## Usage

```ts
import { createTestWorld, serializeScene, snapshotsEqual } from '@flare-engine/testing';
import { Position, Velocity } from '@flare-engine/ecs';

const { world, loop, stepFrames } = createTestWorld({ fixedDt: 1 / 60 });
const e = world.spawn();
world.add(e, Position, { x: 0, y: 0 });
world.add(e, Velocity, { x: 60, y: 0 });

// The loop runs only what is added to it: here, one movement step per frame.
loop.onUpdate.add((dt) => {
  const pos = world.get(e, Position);
  const vel = world.get(e, Velocity);
  if (pos && vel) pos.x += vel.x * dt;
});

const before = serializeScene(world, [Position]);
stepFrames(60, 1 / 60);
const after = serializeScene(world, [Position]);

// components values are typed unknown; cast to the component shape to read fields
const posX = (after.entities[0]?.components['Position'] as { x: number } | undefined)?.x ?? 0;
// 60 units per second for one second; compare a sum of float steps with a tolerance
const moved: boolean = Math.abs(posX - 60) < 1e-6;
// a snapshot copies component data, so `before` still holds x = 0
const changed: boolean = !snapshotsEqual(before, after);
```

## Headless context

`createHeadlessContext` returns the `createTestWorld` members plus a real `Camera2D`, a `MockInputManager`, an `AssetManager` with a resolve-`null` loader, a permissive `SpriteSheet` and a caller-supplied `scenes` slot. `loop.onLateUpdate` runs `camera.update(dt)` then `input.update()` each frame, the same wiring `GameView` installs.

```ts
import { getFrame } from '@flare-engine/assets';
import { createHeadlessContext } from '@flare-engine/testing';

const ctx = createHeadlessContext({ viewportWidth: 320, viewportHeight: 180 });
ctx.camera.shake(8, 0.5);
ctx.input.tap(10, 10);
ctx.stepFrames(10);

// camera.update(dt) and input.update() ran on every stepped frame
const shaking: boolean = ctx.camera.effectiveX !== ctx.camera.x;
const tapCleared: boolean = ctx.input.pointer.justPressed === false;
// the permissive sheet resolves every frame name to its single 8x8 frame
const frame = getFrame(ctx.sheet, 'any-name');
```

## Counting allocations

`countAllocations(fn, calls = 200)` returns how many heap objects `calls` consecutive calls of `fn` create: `0` for a path that allocates nothing, `calls` for one that allocates one object per call. Use it to test a hot path that is documented as zero-alloc.

It is the separate `@flare-engine/testing/alloc` entry because it runs under Bun only: it reads JavaScriptCore's per-type object counts through `bun:jsc`. The package root does not import it, so the other helpers keep working in any runner. It is tested on Bun 1.3.11 and 1.4.5.

```ts
import { expect, test } from 'bun:test';
import { countAllocations } from '@flare-engine/testing/alloc';

const out = new Float32Array(64);
let frame = 0;
const update = (): void => {
  out[frame++ % out.length] = frame;
};

test('update allocates nothing', () => {
  // Reach steady state first, so pools are full and the path is compiled.
  for (let i = 0; i < 1000; i++) update();
  expect(countAllocations(update)).toBe(0);
});
```

How it counts: it forces a collection, reads the count of every object type, runs the window, and reads the counts again with no collection in between. An object a call created is still in the second reading even when nothing references it. The readings' own objects are subtracted type by type, and the shapes and compiled code the engine creates for itself are left out. It measures up to 20 windows, stopping at the first that reads 0, and returns the smallest count, so what the engine allocates for itself while it compiles the path is not reported.

This is not a `heapUsed` delta. `process.memoryUsage().heapUsed` is the footprint of the heap's blocks: it moves when a collection runs, not when an object is created.

Limits:

- Keep the window short. Over a long one the garbage the calls leave can start a collection inside the window, and the count comes out too low.
- An object that never leaves the function that created it may not be counted. The JIT removes such an allocation, so no object is created. Warm the path up before measuring, because that depends on the tier the code runs in.
- An allocation that is not made in every window is not reported: a pool that grows once, a cache that fills. Measure in steady state.
- Build the arguments outside `fn`. A closure or an object literal created inside `fn` can count as an allocation of the path.

## Bench harnesses

`createBenchSession` is a test-runner primitive, not an app-side one. It replaces `Math.random` with a seeded RNG for the life of the session (until `end()` restores it), and its `whenDone` latch is a Promise for a test to `await` — not a synchronous flag a render loop can poll each frame. It is meant to wrap one deterministic scenario inside a test runner.

In-app bench harnesses — a scenario runner that ships in app code, its done-latch (a synchronous `isBenchDone()` or similar), its flags and its reporting — are **consumer-owned**. The engine does not ship one, and no runtime package re-exports `createBenchSession`. Write the harness in the app; share with it only what it actually needs from the engine (for example a `SeededRNG` from `@flare-engine/math`).

An app that does want the seeded session at runtime may list `@flare-engine/testing` as a regular `dependency` instead of a `devDependency`. Its own dependencies are the `@flare-engine/*` runtime packages `assets`, `core`, `ecs`, `input`, `math` and `render` only, with no peer dependencies, so nothing outside the engine enters the bundle.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-enginetesting).

## License

Apache-2.0
