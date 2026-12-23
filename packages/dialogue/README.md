# @flare-engine/dialogue

Branching dialogue graphs — `LineNode` / `ChoiceNode` / `BranchNode` / `ActionNode` / `EndNode`. `DialogueRunner` advances the graph with caller-supplied `ConditionResolver` + `ActionHandler` + `VariableBag`. `interpolate` substitutes `{var}` tokens. `createTextReveal` is a typewriter state machine. No rendering — pair with `@flare-engine/ui` `DialoguePanel` for the view layer.

## Install

```sh
bun add @flare-engine/dialogue
```

## Usage

```ts
import { createDialogueGraph, createDialogueRunner, createTextReveal } from '@flare-engine/dialogue';

const graph = createDialogueGraph('intro', 'start', {
  start: { kind: 'line', speaker: 'mage', text: 'Hello {playerName}.', next: 'choice' },
  choice: { kind: 'choice', options: [] },
});

const runner = createDialogueRunner({
  conditions: () => true,
  actions: (key: string) => { /* fire action `key` */ },
});

runner.start(graph, { playerName: 'Twardowski' });

const reveal = createTextReveal('Hello.');
```

An action handler, an `onAction` listener, the condition resolver and the `onError` hook may call `runner.stop()` or `runner.start(otherGraph)`. The walk that reached the node stops there: it emits nothing more and `onEnd` does not fire for it, so an action can close the conversation or hand over to another graph. When it is an `onAction` listener that stops or replaces the walk, the action handler is still called for that action afterwards, so the action's effect is not lost: after `stop()` it runs with the runner idle, and after `start(otherGraph)` it runs once the other graph has reached its first line or choice.

`updateTextReveal` counts UTF-16 code units but never shows half a surrogate pair: an emoji or another character outside the Basic Multilingual Plane appears whole. An emoji built from several code points (a flag, a ZWJ sequence) and a letter with combining marks still appear one code point at a time.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-enginedialogue).

## License

Apache-2.0
