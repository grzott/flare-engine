import { describe, expect, spyOn, test } from 'bun:test';
import { createDialogueGraph, type DialogueNode } from '../src/graph.js';
import {
  createDialogueRunner,
  type DialogueChoiceEvent,
  DialogueError,
  interpolate,
} from '../src/runner.js';

// ─── Helpers ─────────────────────────────────────────────────────

function simpleGraph(): ReturnType<typeof createDialogueGraph> {
  const nodes: Record<string, DialogueNode> = {
    line1: {
      kind: 'line',
      speaker: 'NPC',
      text: 'Hello, {name}!',
      next: 'line2',
    },
    line2: { kind: 'line', speaker: 'NPC', text: 'How are you?', next: null },
  };
  return createDialogueGraph('simple', 'line1', nodes);
}

function choiceGraph(): ReturnType<typeof createDialogueGraph> {
  const nodes: Record<string, DialogueNode> = {
    greet: {
      kind: 'line',
      speaker: 'NPC',
      text: 'Choose wisely.',
      next: 'ask',
    },
    ask: {
      kind: 'choice',
      prompt: 'What do you do?',
      speaker: 'NPC',
      options: [
        { text: 'Fight', next: 'fight' },
        { text: 'Run', next: 'run' },
        { text: 'Secret', next: 'secret', condition: 'hasSecretKey' },
      ],
    },
    fight: { kind: 'line', speaker: 'NPC', text: 'You fight!', next: 'end' },
    run: { kind: 'line', speaker: 'NPC', text: 'You run!', next: 'end' },
    secret: { kind: 'line', speaker: 'NPC', text: 'Secret path!', next: 'end' },
    end: { kind: 'end' },
  };
  return createDialogueGraph('choice', 'greet', nodes);
}

function branchGraph(): ReturnType<typeof createDialogueGraph> {
  const nodes: Record<string, DialogueNode> = {
    check: {
      kind: 'branch',
      arms: [
        { condition: 'rich', next: 'rich_line' },
        { condition: 'poor', next: 'poor_line' },
      ],
      fallback: 'default_line',
    },
    rich_line: {
      kind: 'line',
      speaker: 'NPC',
      text: 'Welcome, noble one!',
      next: null,
    },
    poor_line: {
      kind: 'line',
      speaker: 'NPC',
      text: 'Spare some coins?',
      next: null,
    },
    default_line: { kind: 'line', speaker: 'NPC', text: 'Hello.', next: null },
  };
  return createDialogueGraph('branch', 'check', nodes);
}

function actionGraph(): ReturnType<typeof createDialogueGraph> {
  const nodes: Record<string, DialogueNode> = {
    start: { kind: 'action', action: 'giveItem', next: 'thanks' },
    thanks: { kind: 'line', speaker: 'NPC', text: 'Here you go!', next: null },
  };
  return createDialogueGraph('action', 'start', nodes);
}

// ─── interpolate ─────────────────────────────────────────────────

describe('interpolate', () => {
  test('replaces {var} placeholders', () => {
    expect(interpolate('Hello, {name}!', { name: 'Alice' })).toBe('Hello, Alice!');
  });

  test('handles multiple variables', () => {
    expect(interpolate('{a} and {b}', { a: '1', b: '2' })).toBe('1 and 2');
  });

  test('handles numeric values', () => {
    expect(interpolate('HP: {hp}', { hp: 42 })).toBe('HP: 42');
  });

  test('leaves unknown vars as-is', () => {
    expect(interpolate('Hello, {name}!', {})).toBe('Hello, {name}!');
  });

  test('no placeholders returns same string', () => {
    expect(interpolate('No vars here', {})).toBe('No vars here');
  });
});

// ─── createDialogueRunner ────────────────────────────────────────

describe('createDialogueRunner', () => {
  test('starts idle', () => {
    const runner = createDialogueRunner();
    expect(runner.state).toBe('idle');
    expect(runner.currentNodeId).toBeNull();
    expect(runner.graphId).toBeNull();
  });

  test('walks a simple line sequence', () => {
    const runner = createDialogueRunner();
    const lines: string[] = [];
    runner.onLine.add((e) => lines.push(e.text));

    let ended = false;
    runner.onEnd.add(() => {
      ended = true;
    });

    runner.start(simpleGraph(), { name: 'Hero' });

    expect(runner.state).toBe('running');
    expect(runner.graphId).toBe('simple');
    expect(lines).toEqual(['Hello, Hero!']);

    runner.advance();
    expect(lines).toEqual(['Hello, Hero!', 'How are you?']);

    runner.advance(); // line2.next is null → end
    expect(runner.state).toBe('ended');
    expect(ended).toBe(true);
  });

  test('handles choice nodes', () => {
    const runner = createDialogueRunner({ conditions: () => false }); // hide secret option
    const lines: string[] = [];
    let lastChoice: { options: readonly { text: string }[] } | null = null;

    runner.onLine.add((e) => lines.push(e.text));
    runner.onChoice.add((e) => {
      lastChoice = e;
    });

    runner.start(choiceGraph());
    expect(lines).toEqual(['Choose wisely.']);

    runner.advance(); // → choice node
    expect(runner.state).toBe('waiting-choice');
    expect(lastChoice).not.toBeNull();
    // Secret option should be hidden (condition returns false)
    expect(lastChoice!.options.length).toBe(2);
    expect(lastChoice!.options[0]!.text).toBe('Fight');

    runner.selectChoice(0); // → fight
    expect(lines).toEqual(['Choose wisely.', 'You fight!']);
  });

  test('choice with conditions showing conditional option', () => {
    const runner = createDialogueRunner({
      conditions: (key) => key === 'hasSecretKey',
    });
    let lastChoice: { options: readonly { text: string }[] } | null = null;
    runner.onChoice.add((e) => {
      lastChoice = e;
    });

    runner.start(choiceGraph());
    runner.advance(); // → choice

    expect(lastChoice!.options.length).toBe(3);
    expect(lastChoice!.options[2]!.text).toBe('Secret');
  });

  // The hidden option sits in the middle, so the second visible option is raw option 2.
  function hiddenMiddleGraph(): ReturnType<typeof createDialogueGraph> {
    const nodes: Record<string, DialogueNode> = {
      ask: {
        kind: 'choice',
        prompt: 'Where to, {name}?',
        speaker: 'Guide',
        options: [
          { text: 'Go to {town}', next: 'town' },
          { text: 'Use the key', next: 'vault', condition: 'hasKey' },
          { text: 'Stay, {name}', next: 'stay' },
        ],
      },
      town: { kind: 'line', speaker: 'Guide', text: 'To town.', next: null },
      vault: { kind: 'line', speaker: 'Guide', text: 'The vault opens.', next: null },
      stay: { kind: 'line', speaker: 'Guide', text: 'You stay.', next: null },
    };
    return createDialogueGraph('hidden_middle', 'ask', nodes);
  }

  test('choice event carries interpolated prompt and options, speaker and node id', () => {
    const runner = createDialogueRunner({ conditions: (key) => key !== 'hasKey' });
    const events: DialogueChoiceEvent[] = [];
    runner.onChoice.add((e) => events.push({ ...e, options: e.options.map((o) => ({ ...o })) }));

    runner.start(hiddenMiddleGraph(), { name: 'Hero', town: 'Riverton' });

    expect(events).toEqual([
      {
        prompt: 'Where to, Hero?',
        speaker: 'Guide',
        options: [
          { index: 0, text: 'Go to Riverton', next: 'town' },
          { index: 1, text: 'Stay, Hero', next: 'stay' },
        ],
        nodeId: 'ask',
      },
    ]);
  });

  test('selectChoice indexes the visible options, skipping a hidden middle option', () => {
    const runner = createDialogueRunner({ conditions: (key) => key !== 'hasKey' });
    const lines: string[] = [];
    runner.onLine.add((e) => lines.push(e.text));

    runner.start(hiddenMiddleGraph(), { name: 'Hero', town: 'Riverton' });
    expect(runner.state).toBe('waiting-choice');

    runner.selectChoice(1);
    expect(lines).toEqual(['You stay.']);
    expect(runner.currentNodeId).toBe('stay');
    expect(runner.state).toBe('running');
  });

  test('selectChoice with an out-of-range index is a no-op', () => {
    const runner = createDialogueRunner({ conditions: (key) => key !== 'hasKey' });
    const lines: string[] = [];
    let ended = 0;
    runner.onLine.add((e) => lines.push(e.text));
    runner.onEnd.add(() => ended++);

    runner.start(hiddenMiddleGraph(), { name: 'Hero', town: 'Riverton' });

    // Two options are visible, so 2 is already out of range even though raw option 2 exists.
    for (const index of [99, 2, -1]) {
      runner.selectChoice(index);
      expect(runner.state).toBe('waiting-choice');
      expect(runner.currentNodeId).toBe('ask');
    }
    expect(lines).toEqual([]);
    expect(ended).toBe(0);

    // The choice is still answerable afterwards.
    runner.selectChoice(0);
    expect(lines).toEqual(['To town.']);
  });

  test('handles branch nodes', () => {
    const runner = createDialogueRunner({
      conditions: (key) => key === 'poor',
    });
    const lines: string[] = [];
    runner.onLine.add((e) => lines.push(e.text));

    runner.start(branchGraph());
    expect(lines).toEqual(['Spare some coins?']);
  });

  test('branch fallback when no arm matches', () => {
    const runner = createDialogueRunner({ conditions: () => false });
    const lines: string[] = [];
    runner.onLine.add((e) => lines.push(e.text));

    runner.start(branchGraph());
    expect(lines).toEqual(['Hello.']);
  });

  test('handles action nodes', () => {
    const actions: string[] = [];
    const runner = createDialogueRunner({
      actions: (key) => {
        actions.push(key);
      },
    });
    const lines: string[] = [];
    runner.onLine.add((e) => lines.push(e.text));

    runner.start(actionGraph());
    expect(actions).toEqual(['giveItem']);
    expect(lines).toEqual(['Here you go!']);
  });

  test('does not wait for an async action handler', async () => {
    let settled = false;
    let resolveHandler: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      resolveHandler = resolve;
    }).then(() => {
      settled = true;
    });
    const runner = createDialogueRunner({ actions: () => pending });
    const lines: string[] = [];
    runner.onLine.add((e) => lines.push(e.text));

    runner.start(actionGraph());

    expect(settled).toBe(false);
    expect(runner.currentNodeId).toBe('thanks');
    expect(runner.state).toBe('running');
    expect(lines).toEqual(['Here you go!']);

    runner.advance();
    expect(settled).toBe(false);
    expect(runner.state).toBe('ended');

    resolveHandler();
    await pending;
    expect(settled).toBe(true);
  });

  test('action signal fires', () => {
    const signalActions: string[] = [];
    const runner = createDialogueRunner();
    runner.onAction.add((key) => {
      signalActions.push(key);
    });

    runner.start(actionGraph());
    expect(signalActions).toEqual(['giveItem']);
  });

  test('emits onAction before calling the action handler', () => {
    const order: string[] = [];
    const runner = createDialogueRunner({
      actions: (key) => {
        order.push(`handler:${key}`);
      },
    });
    runner.onAction.add((key) => {
      order.push(`signal:${key}`);
    });

    runner.start(actionGraph());
    expect(order).toEqual(['signal:giveItem', 'handler:giveItem']);
  });

  test('advance is a no-op while waiting for a choice', () => {
    const runner = createDialogueRunner({ conditions: () => false });
    const lines: string[] = [];
    let choices = 0;
    let ended = 0;
    runner.onLine.add((e) => lines.push(e.text));
    runner.onChoice.add(() => choices++);
    runner.onEnd.add(() => ended++);

    runner.start(choiceGraph());
    runner.advance(); // → choice node
    expect(runner.state).toBe('waiting-choice');

    runner.advance();
    runner.advance();
    expect(runner.state).toBe('waiting-choice');
    expect(runner.currentNodeId).toBe('ask');
    expect(lines).toEqual(['Choose wisely.']);
    expect(choices).toBe(1);
    expect(ended).toBe(0);

    // The choice is still answerable afterwards.
    runner.selectChoice(1);
    expect(lines).toEqual(['Choose wisely.', 'You run!']);
  });

  test('stop resets state', () => {
    const runner = createDialogueRunner();
    runner.start(simpleGraph());
    expect(runner.state).toBe('running');

    runner.stop();
    expect(runner.state).toBe('idle');
    expect(runner.currentNodeId).toBeNull();
    expect(runner.graphId).toBeNull();
  });

  test('advance is no-op when not running', () => {
    const runner = createDialogueRunner();
    runner.advance(); // no crash when idle
    expect(runner.state).toBe('idle');
  });

  test('selectChoice is no-op when not waiting', () => {
    const runner = createDialogueRunner();
    runner.start(simpleGraph());
    runner.selectChoice(0); // no crash, we're on a line node
    expect(runner.state).toBe('running');
  });

  test('missing next node ends conversation', () => {
    const nodes: Record<string, DialogueNode> = {
      start: { kind: 'line', speaker: 'A', text: 'Hi', next: 'missing' },
    };
    const graph = createDialogueGraph('broken', 'start', nodes);
    const runner = createDialogueRunner();
    runner.start(graph);
    runner.advance(); // next → 'missing' → not found → end
    expect(runner.state).toBe('ended');
  });

  test('end node emits graph id', () => {
    const nodes: Record<string, DialogueNode> = {
      start: { kind: 'end' },
    };
    const graph = createDialogueGraph('myGraph', 'start', nodes);
    const runner = createDialogueRunner();
    let endedWith = '';
    runner.onEnd.add((id) => {
      endedWith = id;
    });
    runner.start(graph);
    expect(endedWith).toBe('myGraph');
  });

  test('choice with all options hidden ends', () => {
    const nodes: Record<string, DialogueNode> = {
      start: {
        kind: 'choice',
        options: [
          { text: 'A', next: 'a', condition: 'nope' },
          { text: 'B', next: 'b', condition: 'nope' },
        ],
      },
    };
    const graph = createDialogueGraph('empty_choice', 'start', nodes);
    const runner = createDialogueRunner({ conditions: () => false });
    runner.start(graph);
    expect(runner.state).toBe('ended');
  });

  test('branch with null fallback ends', () => {
    const nodes: Record<string, DialogueNode> = {
      start: {
        kind: 'branch',
        arms: [{ condition: 'x', next: 'y' }],
        fallback: null,
      },
    };
    const graph = createDialogueGraph('br_null', 'start', nodes);
    const runner = createDialogueRunner({ conditions: () => false });
    runner.start(graph);
    expect(runner.state).toBe('ended');
  });

  test('action with null next ends', () => {
    const nodes: Record<string, DialogueNode> = {
      start: { kind: 'action', action: 'doStuff', next: null },
    };
    const graph = createDialogueGraph('act_end', 'start', nodes);
    const runner = createDialogueRunner();
    runner.start(graph);
    expect(runner.state).toBe('ended');
  });

  test('forwards speakerPortraitKey from LineNode to DialogueLineEvent', () => {
    const nodes: Record<string, DialogueNode> = {
      l1: {
        kind: 'line',
        speaker: 'NPC',
        speakerPortraitKey: 'portrait:rokita',
        text: 'Greetings.',
        next: 'l2',
      },
      l2: { kind: 'line', speaker: 'Hero', text: 'Hello.', next: null },
    };
    const graph = createDialogueGraph('portraits', 'l1', nodes);
    const runner = createDialogueRunner();
    const keys: Array<string | undefined> = [];
    runner.onLine.add((e) => keys.push(e.speakerPortraitKey));

    runner.start(graph);
    runner.advance();
    expect(keys).toEqual(['portrait:rokita', undefined]);
  });
});

describe('DialogueError diagnostics', () => {
  function danglingGraph(graphId: string): ReturnType<typeof createDialogueGraph> {
    const nodes: Record<string, DialogueNode> = {
      start: { kind: 'line', speaker: 'A', text: 'Hi', next: 'ghost' },
    };
    return createDialogueGraph(graphId, 'start', nodes);
  }

  test('onError observes dangling id', () => {
    const graph = danglingGraph('dangle');
    let received: DialogueError | null = null;
    const runner = createDialogueRunner({
      onError: (err) => {
        received = err;
      },
    });

    runner.start(graph);
    runner.advance(); // next → 'ghost' → not found

    expect(received).toBeInstanceOf(DialogueError);
    expect(received!.code).toBe('missing-node');
    expect(received!.missingId).toBe('ghost');
    expect(received!.nodeId).toBe('start');
    expect(runner.state).toBe('ended');
  });

  test('onError observes a missing start node, with the missing id as nodeId', () => {
    const graph = createDialogueGraph('no_start', 'ghost', {});
    const errors: DialogueError[] = [];
    const ends: string[] = [];
    const runner = createDialogueRunner({ onError: (err) => errors.push(err) });
    runner.onEnd.add((id) => ends.push(id));

    runner.start(graph);

    expect(errors.length).toBe(1);
    const err = errors[0]!;
    expect(err).toBeInstanceOf(DialogueError);
    expect(err.code).toBe('missing-node');
    expect(err.missingId).toBe('ghost');
    // There is no source node, so nodeId falls back to the id that was not found.
    expect(err.nodeId).toBe('ghost');
    expect(err.message).toContain("'no_start'");
    expect(err.message).toContain("missing node 'ghost' as its start node");
    expect(err.message).not.toContain('from node');
    expect(runner.state).toBe('ended');
    expect(runner.currentNodeId).toBeNull();
    expect(ends).toEqual(['no_start']);
  });

  test('default logs console.warn on dangling id', () => {
    const graph = danglingGraph('dangle2');
    const runner = createDialogueRunner(); // no onError

    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      runner.start(graph);
      runner.advance();

      expect(warn).toHaveBeenCalledTimes(1);
      const firstArg = warn.mock.calls[0]?.[0];
      expect(String(firstArg)).toContain('ghost');
    } finally {
      warn.mockRestore();
    }

    expect(runner.state).toBe('ended');
  });

  test('cycle throws typed DialogueError not RangeError', () => {
    const nodes: Record<string, DialogueNode> = {
      a: { kind: 'branch', arms: [{ condition: 'always', next: 'b' }], fallback: null },
      b: { kind: 'branch', arms: [{ condition: 'always', next: 'a' }], fallback: null },
    };
    const graph = createDialogueGraph('cycle_test', 'a', nodes);

    expect(() => {
      createDialogueRunner({ conditions: () => true }).start(graph);
    }).toThrow(DialogueError);

    let thrown: unknown;
    try {
      createDialogueRunner({ conditions: () => true }).start(graph);
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(DialogueError);
    expect((thrown as DialogueError).code).toBe('cycle');
    expect(thrown instanceof RangeError).toBe(false);
  });
});

describe('interpolate prototype safety', () => {
  test('does not leak constructor from prototype', () => {
    expect(interpolate('{constructor}', {})).toBe('{constructor}');
  });

  test('does not leak toString from prototype', () => {
    expect(interpolate('{toString}', {})).toBe('{toString}');
  });

  test('supports explicit own property named constructor', () => {
    expect(interpolate('{constructor}', { constructor: 'Aeron' })).toBe('Aeron');
  });
});

describe('runner prototype safety', () => {
  test('runner ends cleanly when a node id resolves to a prototype key', () => {
    const nodes: Record<string, DialogueNode> = {
      start: { kind: 'line', speaker: 'A', text: 'Hi', next: '__proto__' },
    };
    const graph = createDialogueGraph('proto_test', 'start', nodes);
    // Container rather than a bare `let`: control-flow analysis cannot see the callback assignment
    // and narrows a `let` back to `null` at the assertions below, which is what forced the cast
    // this replaces. A property read is not narrowed that way.
    const captured: { error: DialogueError | null } = { error: null };
    const runner = createDialogueRunner({
      onError: (err) => {
        captured.error = err;
      },
    });
    runner.start(graph);
    runner.advance();
    expect(runner.state).toBe('ended');
    expect(captured.error).toBeInstanceOf(DialogueError);
    expect(captured.error?.code).toBe('missing-node');
  });
});

describe('stop() and start() from inside a walk', () => {
  /** Records every line, choice, action and end the runner emits, in order. */
  function record(runner: ReturnType<typeof createDialogueRunner>): string[] {
    const events: string[] = [];
    runner.onLine.add((e) => events.push(`line:${e.text}`));
    runner.onChoice.add((e) => events.push(`choice:${e.nodeId}`));
    runner.onAction.add((key) => events.push(`action:${key}`));
    runner.onEnd.add((graphId) => events.push(`end:${graphId}`));
    return events;
  }

  function actionThenLine(next: string | null): ReturnType<typeof createDialogueGraph> {
    return createDialogueGraph('A', 'act', {
      act: { kind: 'action', action: 'openShop', next },
      tail: { kind: 'line', speaker: 'NPC', text: 'A tail', next: null },
    });
  }

  test('an action handler that stops the runner ends the walk there, when the action leads on', () => {
    const runner = createDialogueRunner({ actions: () => runner.stop() });
    const events = record(runner);

    runner.start(actionThenLine('tail'));

    expect(events).toEqual(['action:openShop']);
    expect(runner.state).toBe('idle');
    expect(runner.currentNodeId).toBeNull();
    expect(runner.graphId).toBeNull();
  });

  test('an action handler that stops the runner on the last node leaves it idle, with no onEnd', () => {
    const runner = createDialogueRunner({ actions: () => runner.stop() });
    const events = record(runner);

    runner.start(actionThenLine(null));

    expect(events).toEqual(['action:openShop']);
    expect(runner.state).toBe('idle');
  });

  test('a stop from an action reached by advance() does not throw out of advance()', () => {
    const runner = createDialogueRunner({ actions: () => runner.stop() });
    const events = record(runner);
    runner.start(
      createDialogueGraph('A', 'hello', {
        hello: { kind: 'line', speaker: 'NPC', text: 'Hello', next: 'act' },
        act: { kind: 'action', action: 'openShop', next: 'tail' },
        tail: { kind: 'line', speaker: 'NPC', text: 'A tail', next: null },
      }),
    );

    runner.advance();

    expect(events).toEqual(['line:Hello', 'action:openShop']);
    expect(runner.state).toBe('idle');
  });

  test('an onAction listener that stops the runner ends the walk the same way', () => {
    const runner = createDialogueRunner();
    const events = record(runner);
    runner.onAction.add(() => runner.stop());

    runner.start(actionThenLine('tail'));

    expect(events).toEqual(['action:openShop']);
    expect(runner.state).toBe('idle');
  });

  test('an action handler that starts another graph hands over to it', () => {
    const graphB = createDialogueGraph('B', 'first', {
      first: { kind: 'line', speaker: 'NPC', text: 'B first', next: 'second' },
      second: { kind: 'line', speaker: 'NPC', text: 'B second', next: null },
      // Same id as the node graph A's action leads to.
      tail: { kind: 'line', speaker: 'NPC', text: 'B tail', next: null },
    });
    const runner = createDialogueRunner({ actions: () => runner.start(graphB) });
    const events = record(runner);

    runner.start(actionThenLine('tail'));

    expect(events).toEqual(['action:openShop', 'line:B first']);
    expect(runner.graphId).toBe('B');
    expect(runner.currentNodeId).toBe('first');
    expect(runner.state).toBe('running');

    runner.advance();
    runner.advance();
    expect(events).toEqual(['action:openShop', 'line:B first', 'line:B second', 'end:B']);
  });

  test('a condition resolver that stops the runner on a branch ends the walk there', () => {
    const runner = createDialogueRunner({
      conditions: () => {
        runner.stop();
        return true;
      },
    });
    const events = record(runner);

    runner.start(branchGraph());

    expect(events).toEqual([]);
    expect(runner.state).toBe('idle');
    expect(runner.currentNodeId).toBeNull();
  });

  test('a condition resolver that stops the runner on a choice emits no choice and no end', () => {
    const runner = createDialogueRunner({
      conditions: () => {
        runner.stop();
        return false;
      },
    });
    const events = record(runner);
    runner.start(choiceGraph());

    runner.advance();

    expect(events).toEqual(['line:Choose wisely.']);
    expect(runner.state).toBe('idle');
    runner.selectChoice(0);
    expect(events).toEqual(['line:Choose wisely.']);
  });

  test('an onError hook that starts another graph is not ended by the graph it replaced', () => {
    const fallback = createDialogueGraph('fallback', 'sorry', {
      sorry: { kind: 'line', speaker: 'NPC', text: 'Sorry?', next: null },
    });
    const runner = createDialogueRunner({ onError: () => runner.start(fallback) });
    const events = record(runner);

    runner.start(
      createDialogueGraph('broken', 'hello', {
        hello: { kind: 'line', speaker: 'NPC', text: 'Hello', next: 'nowhere' },
      }),
    );
    runner.advance();

    expect(events).toEqual(['line:Hello', 'line:Sorry?']);
    expect(runner.graphId).toBe('fallback');
    expect(runner.state).toBe('running');
    expect(runner.currentNodeId).toBe('sorry');
  });

  test('the action handler still runs, once, after an onAction listener stopped the walk', () => {
    const events: string[] = [];
    const runner = createDialogueRunner({
      actions: (key) => {
        events.push(`handler:${key}:${runner.state}`);
      },
    });
    runner.onLine.add((e) => events.push(`line:${e.text}`));
    runner.onEnd.add((graphId) => events.push(`end:${graphId}`));
    runner.onAction.add(() => runner.stop());

    runner.start(actionThenLine('tail'));

    expect(events).toEqual(['handler:openShop:idle']);
    expect(runner.state).toBe('idle');
    expect(runner.graphId).toBeNull();
  });

  test('the action handler runs after the graph an onAction listener started has reached its first line', () => {
    const graphB = createDialogueGraph('B', 'first', {
      first: { kind: 'line', speaker: 'NPC', text: 'B first', next: null },
      tail: { kind: 'line', speaker: 'NPC', text: 'B tail', next: null },
    });
    const events: string[] = [];
    const runner = createDialogueRunner({
      actions: (key) => {
        events.push(`handler:${key}:${runner.graphId}`);
      },
    });
    runner.onLine.add((e) => events.push(`line:${e.text}`));
    runner.onEnd.add((graphId) => events.push(`end:${graphId}`));
    runner.onAction.add(() => runner.start(graphB));

    runner.start(actionThenLine('tail'));

    expect(events).toEqual(['line:B first', 'handler:openShop:B']);
    expect(runner.currentNodeId).toBe('first');
    expect(runner.state).toBe('running');
  });

  test('a condition resolver that stopped the runner is not asked about the remaining branch arms', () => {
    const asked: string[] = [];
    const runner = createDialogueRunner({
      conditions: (key) => {
        asked.push(key);
        runner.stop();
        return false;
      },
    });

    runner.start(branchGraph());

    expect(asked).toEqual(['rich']);
    expect(runner.state).toBe('idle');
  });

  test('a condition resolver that stopped the runner is not asked about the remaining options', () => {
    const asked: string[] = [];
    const runner = createDialogueRunner({
      conditions: (key) => {
        asked.push(key);
        runner.stop();
        return true;
      },
    });
    const events = record(runner);

    runner.start(
      createDialogueGraph('gated', 'ask', {
        ask: {
          kind: 'choice',
          options: [
            { text: 'Bribe', next: 'done', condition: 'rich' },
            { text: 'Sneak', next: 'done', condition: 'sneaky' },
          ],
        },
        done: { kind: 'end' },
      }),
    );

    expect(asked).toEqual(['rich']);
    expect(events).toEqual([]);
    expect(runner.state).toBe('idle');
  });

  test('a walk nobody interrupts still ends with onEnd', () => {
    const runner = createDialogueRunner({ actions: () => {} });
    const events = record(runner);

    runner.start(actionThenLine(null));

    expect(events).toEqual(['action:openShop', 'end:A']);
    expect(runner.state).toBe('ended');
  });
});
