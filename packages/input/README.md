# @flare-engine/input

Pointer / touch / gesture / virtual-control / gamepad / keyboard input. `InputManager` polls per frame; `Pointer` exposes the primary touch (the finger that started the current gesture) with `isDown` / `justPressed` / `delta` — other simultaneous touches reach only `touches[]`, never `pointer`, and when the primary lifts it does not transfer to a remaining finger: `pointer` stays unset until every touch is up and a fresh press starts a new primary; `GestureDetector` emits tap / swipe / pinch / long-press; data-only `VirtualJoystick` + `VirtualButton` state (RN components live in `@flare-engine/react`); `GamepadSource` + `RemapTable` cover gamepad polling and persistent rebinds; `createKeyboard` provides buffered `isDown` / `wasPressed` / `wasReleased` edges per `KeyboardEvent.code` with blur-clears-held semantics.

Per-frame edge flags come in two deliberate shapes: per-thing boolean fields (`Pointer.justPressed/justReleased`, `VirtualButtonState.justPressed/justReleased`, `GamepadButtonState.justPressed/justReleased`) for state you already hold a reference to, and keyed query functions (`KeyboardState.wasPressed/wasReleased(code)`, `wasButtonPressed/wasButtonReleased(state, button)`) for state addressed by an id.

## Install

```sh
bun add @flare-engine/input
```

## Usage

```ts
import {
  InputManager,
  GestureDetector,
  createWebGamepadSource,
  attachKeyboardListeners,
} from '@flare-engine/input';

const input = new InputManager();
const gestures = new GestureDetector();
gestures.onSwipe.add((e) => console.log(e.direction));

// Web: attach turnkey keyboard listener (mobile/RN: call input.keyboard.keyDown/keyUp directly)
attachKeyboardListeners(input.keyboard, window);

const gamepads = createWebGamepadSource(navigator);

// Once per frame: poll, let game logic read, then reset.
function frame(): void {
  input.pollGamepads(gamepads);
  if (input.pointer.justPressed || input.keyboard.wasPressed('Space')) {
    // game logic reads input here
  }
  input.update(); // last: resets every per-frame edge flag, keyboard and gamepad included
}
```

`update()` goes at the end of the frame. Events arrive between frames, so calling it before game logic clears `justPressed`, `wasPressed` and the gamepad edges before anything reads them. `<GameView>` and `createHeadlessContext` already call it after the frame's updates.

### Edges and the fixed step

Edge flags (`justPressed`, `justReleased`, `wasPressed`, `wasReleased` and the gamepad edges) last one rendered frame. Read them in `onUpdate`, which runs once per frame, so it sees every edge exactly once. Do not read them in `onFixedUpdate`: it runs zero or more times per frame, before `onUpdate`. A frame with no fixed step clears the edge before a fixed step has seen it, and a frame with two fixed steps shows the same edge to both. This happens on any display that refreshes faster than the fixed rate, for example a 120 Hz screen with the default `fixedDt` of 1/60 s. Held state (`isDown`, `isPressed`, axes) is safe to read in either place.

When fixed-step logic needs an edge, store it in `onUpdate` and consume it in the next fixed step:

```ts
import { GameLoop } from '@flare-engine/core';
import { InputManager } from '@flare-engine/input';

const loop = new GameLoop({ fixedDt: 1 / 60 });
const input = new InputManager();
let jumpQueued = false;

loop.onUpdate.add(() => {
  // Once per rendered frame: the edge is visible here exactly once.
  if (input.keyboard.wasPressed('Space')) jumpQueued = true;
});

loop.onFixedUpdate.add(() => {
  // Zero or more times per frame: read the stored flag, not the edge.
  if (!jumpQueued) return;
  jumpQueued = false;
  // start the jump in this fixed step
});

loop.onLateUpdate.add(() => input.update()); // <GameView> already does this
```

### Platform coverage

`KeyboardState` and `KeyBindings` are platform-neutral (mobile + web):

- **Web** — `attachKeyboardListeners(kb, window)` is a turnkey DOM adapter that feeds `keyDown`/`keyUp` from native events and calls `kb.clear()` on `blur` (stuck-key guard). It deliberately does NOT call `preventDefault` — bare use lets Space/arrows scroll and Tab move DOM focus. For game-mode input, attach your own listener that `preventDefault`s game keys and forwards `kb.keyDown(ev.code)`.
- **Mobile / RN** — call `kb.keyDown(code)` / `kb.keyUp(code)` directly from a hardware-keyboard native module or an on-screen source. The same edge semantics apply.

```ts
// Action binding example (platform-neutral)
import { InputManager, isActionDown, wasActionPressed, type KeyBindings } from '@flare-engine/input';

const bindings: KeyBindings = { jump: ['Space', 'KeyW'], fire: ['KeyZ', 'KeyJ'] };

function update(input: InputManager, player: { jump(): void; fire(): void }) {
  // in update loop:
  if (wasActionPressed(input.keyboard, bindings, 'jump')) player.jump();
  if (isActionDown(input.keyboard, bindings, 'fire')) player.fire();
}
```

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineinput).

## License

Apache-2.0
