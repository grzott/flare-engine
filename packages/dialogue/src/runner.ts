/**
 * Dialogue runner — walks a DialogueGraph, evaluating conditions,
 * interpolating variables, and emitting signals for each step.
 */

import { Signal } from '@flare-engine/events';
import type { ChoiceNode, DialogueGraph, LineNode } from './graph.js';
import { getNode } from './graph.js';

// ─── Error ───────────────────────────────────────────────────────

export type DialogueErrorCode = 'missing-node' | 'cycle';

export class DialogueError extends Error {
  readonly code: DialogueErrorCode;
  /** Source node whose transition triggered the error (or the entry id when there is no source). */
  readonly nodeId: string;
  /** 'missing-node': the target id that could not be resolved. */
  readonly missingId?: string;
  /** 'cycle': the node-id chain walked before the step budget was exceeded. */
  readonly chain?: readonly string[];

  constructor(
    code: DialogueErrorCode,
    message: string,
    detail: { nodeId: string; missingId?: string; chain?: readonly string[] },
  ) {
    super(message);
    this.name = 'DialogueError';
    this.code = code;
    this.nodeId = detail.nodeId;
    this.missingId = detail.missingId;
    this.chain = detail.chain;
  }
}

// ─── Types ───────────────────────────────────────────────────────

export type ConditionResolver = (key: string) => boolean;
/**
 * Called synchronously when the runner reaches an `ActionNode`, after
 * `onAction` has emitted. The return value is ignored: a returned promise is
 * not awaited, so the runner moves on to the node's `next` before it settles,
 * and nothing handles its rejection — an async handler must catch its own
 * errors.
 *
 * The handler may call `stop()` or `start()` on the runner, and so may an
 * `onAction` listener, the condition resolver and the `onError` hook. The walk
 * that reached the node stops there: it emits nothing more, and `onEnd` does
 * not fire for it.
 *
 * The handler is still called for an action whose `onAction` listener stopped
 * or replaced the walk, once the listeners have returned: after `stop()` it
 * runs with the runner idle, and after `start(other)` it runs when the other
 * graph has already walked to its first line or choice.
 */
export type ActionHandler = (key: string) => void | Promise<void>;
export type VariableBag = Record<string, string | number>;

export interface DialogueLineEvent {
  readonly speaker: string;
  /** Optional portrait key forwarded verbatim from the source LineNode. */
  readonly speakerPortraitKey?: string;
  readonly text: string;
  readonly nodeId: string;
}

export interface DialogueChoiceEvent {
  readonly prompt: string | undefined;
  readonly speaker: string | undefined;
  readonly options: readonly ActiveOption[];
  readonly nodeId: string;
}

export interface ActiveOption {
  readonly index: number;
  readonly text: string;
  readonly next: string;
}

export type DialogueRunnerState = 'idle' | 'running' | 'waiting-choice' | 'ended';

// ─── Interpolation ───────────────────────────────────────────────

export function interpolate(template: string, vars: VariableBag): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const val = Object.hasOwn(vars, key) ? vars[key] : undefined;
    return val !== undefined ? String(val) : `{${key}}`;
  });
}

// ─── Runner ──────────────────────────────────────────────────────

export interface DialogueRunner {
  readonly onLine: Signal<DialogueLineEvent>;
  readonly onChoice: Signal<DialogueChoiceEvent>;
  readonly onAction: Signal<string>;
  readonly onEnd: Signal<string>;

  readonly state: DialogueRunnerState;
  readonly currentNodeId: string | null;
  readonly graphId: string | null;

  start(graph: DialogueGraph, variables?: VariableBag): void;
  advance(): void;
  selectChoice(index: number): void;
  stop(): void;
}

export interface DialogueRunnerOptions {
  conditions?: ConditionResolver;
  actions?: ActionHandler;
  /**
   * Invoked on a recoverable dialogue error — currently a transition to a
   * missing node. Default (no hook): logs a console.warn, then ends.
   */
  onError?: (err: DialogueError) => void;
}

const STEP_BUDGET = 1000;

export function createDialogueRunner(options?: DialogueRunnerOptions): DialogueRunner {
  const onLine = new Signal<DialogueLineEvent>();
  const onChoice = new Signal<DialogueChoiceEvent>();
  const onAction = new Signal<string>();
  const onEnd = new Signal<string>();

  const conditions = options?.conditions ?? (() => true);
  const actions = options?.actions;
  const onError = options?.onError;

  let _state: DialogueRunnerState = 'idle';
  let _graph: DialogueGraph | null = null;
  let _currentNodeId: string | null = null;
  let _vars: VariableBag = {};
  let _activeOptions: ActiveOption[] = [];
  // Bumped by start() and stop(). A walk that sees it change after calling out
  // to a handler or listener has been stopped or replaced, and must not go on.
  let _session = 0;

  function setState(s: DialogueRunnerState): void {
    _state = s;
  }

  function end(): void {
    setState('ended');
    const graphId = _graph?.id ?? '';
    _currentNodeId = null;
    onEnd.emit(graphId);
  }

  function reportMissing(fromNodeId: string | null, missingId: string): void {
    const graphId = _graph?.id ?? '';
    const from = fromNodeId ? ` from node '${fromNodeId}'` : ' as its start node';
    const err = new DialogueError(
      'missing-node',
      `Dialogue '${graphId}' references missing node '${missingId}'${from} — ending conversation.`,
      { nodeId: fromNodeId ?? missingId, missingId },
    );
    if (onError) onError(err);
    else console.warn(err.message);
  }

  function processLine(node: LineNode, nodeId: string): void {
    setState('running');
    const text = interpolate(node.text, _vars);
    onLine.emit({
      speaker: node.speaker,
      speakerPortraitKey: node.speakerPortraitKey,
      text,
      nodeId,
    });
  }

  function processChoice(node: ChoiceNode, nodeId: string): void {
    const session = _session;
    const options: ActiveOption[] = [];
    for (let i = 0; i < node.options.length; i++) {
      const opt = node.options[i]!;
      if (opt.condition) {
        const shown = conditions(opt.condition);
        if (session !== _session) return;
        if (!shown) continue;
      }
      options.push({
        index: options.length,
        text: interpolate(opt.text, _vars),
        next: opt.next,
      });
    }
    _activeOptions = options;

    if (_activeOptions.length === 0) {
      end();
      return;
    }

    setState('waiting-choice');
    onChoice.emit({
      prompt: node.prompt ? interpolate(node.prompt, _vars) : undefined,
      speaker: node.speaker,
      options: _activeOptions,
      nodeId,
    });
  }

  function run(entryId: string, fromNodeId: string | null): void {
    const graph = _graph;
    if (!graph) return;
    const session = _session;

    let currentId: string | null = entryId;
    let from: string | null = fromNodeId;
    const chain: string[] = [];
    let steps = 0;

    while (currentId !== null) {
      const nodeId = currentId;
      const node = getNode(graph, nodeId);

      if (!node) {
        reportMissing(from, nodeId);
        if (session !== _session) return;
        end();
        return;
      }

      chain.push(nodeId);
      if (++steps > STEP_BUDGET) {
        throw new DialogueError(
          'cycle',
          `Dialogue '${graph.id}' cycle detected — step budget exceeded (chain: …${chain.slice(-12).join('→')})`,
          { nodeId, chain: chain.slice() },
        );
      }

      _currentNodeId = nodeId;
      from = nodeId;

      switch (node.kind) {
        case 'line':
          processLine(node, nodeId);
          return;
        case 'choice':
          processChoice(node, nodeId);
          return;
        case 'branch': {
          let next: string | null = node.fallback;
          for (const arm of node.arms) {
            const taken = conditions(arm.condition);
            if (session !== _session) return;
            if (taken) {
              next = arm.next;
              break;
            }
          }
          currentId = next;
          break;
        }
        case 'action':
          onAction.emit(node.action);
          // Not skipped when a listener stopped or replaced the walk: the action
          // was reached, and the handler is where its effect on the game happens.
          actions?.(node.action);
          if (session !== _session) return;
          currentId = node.next;
          break;
        case 'end':
          end();
          return;
      }
    }

    end();
  }

  const runner: DialogueRunner = {
    onLine,
    onChoice,
    onAction,
    onEnd,

    get state() {
      return _state;
    },
    get currentNodeId() {
      return _currentNodeId;
    },
    get graphId() {
      return _graph?.id ?? null;
    },

    start(graph: DialogueGraph, variables?: VariableBag): void {
      _session++;
      _graph = graph;
      _vars = variables ?? {};
      _activeOptions = [];
      setState('running');
      run(graph.start, null);
    },

    advance(): void {
      if (_state !== 'running' || !_graph || !_currentNodeId) return;
      const node = getNode(_graph, _currentNodeId);
      if (node?.kind !== 'line') return;
      if (node.next) {
        run(node.next, _currentNodeId);
      } else {
        end();
      }
    },

    selectChoice(index: number): void {
      if (_state !== 'waiting-choice') return;
      const opt = _activeOptions[index];
      if (!opt) return;
      _activeOptions = [];
      setState('running');
      run(opt.next, _currentNodeId);
    },

    stop(): void {
      _session++;
      setState('idle');
      _graph = null;
      _currentNodeId = null;
      _vars = {};
      _activeOptions = [];
    },
  };

  return runner;
}
