# @flare-engine/events

Type-safe event primitives — `EventEmitter<EventMap>` for keyed events and `Signal<T>` for single-payload broadcast. Both support `once()` and deferred-remove during `emit()`, and every subscription returns an `Unsubscribe` function (a new closure per `on()` / `add()` / `once()` call).

## Install

```sh
bun add @flare-engine/events
```

## Usage

```ts
import { EventEmitter, Signal } from '@flare-engine/events';

type GameEvents = { 'enemy-killed': (e: { id: number; score: number }) => void };
const bus = new EventEmitter<GameEvents>();
const off = bus.on('enemy-killed', (e) => console.log(e.score));

const onHit = new Signal<number>();
onHit.add((dmg) => console.log(dmg));
onHit.emit(10);
```

## Emit semantics

`emit()` iterates the handler set **live** (no per-emit snapshot — this is a hot path):

- A handler **added** during an emit runs in that **same** emit. Exception: a `once()` handler added during an emit waits for the next emit that starts after it was added, which may be a nested one. So a handler that subscribes itself again with `once()` runs once per emit.
- A handler **removed** during an emit still runs for that emit (and any nested emit); the removal takes effect once the outermost emit completes. Exception: a `once()` handler fires at most once, even under a nested emit.
- `Signal.clear()`, `EventEmitter.removeAll()` and `removeAll(event)` during an emit follow the same rule: they remove every handler subscribed at that moment, so those still run for that emit (and any nested emit) and are gone once the outermost emit completes.
- **Adding** a handler again during an emit cancels its pending removal (for `EventEmitter`, on the same event): the handler stays subscribed.
- A `once()` subscription is removed only through the `Unsubscribe` it returns: `remove(handler)` / `off(event, handler)` does not find it, and the handler still fires once.
- `emit()` is **re-entrant** (a handler may call `emit()` again) and **throw-safe**: a throwing handler propagates to the caller but never wedges deferred removal.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineevents).

## License

Apache-2.0
