import { describe, expect, test } from 'bun:test';
import { createDialogueGraph, type DialogueNode, getNode } from '../src/graph.js';

describe('createDialogueGraph', () => {
  test('creates a graph with id, start, and nodes', () => {
    const nodes: Record<string, DialogueNode> = {
      intro: { kind: 'line', speaker: 'NPC', text: 'Hello!', next: null },
    };
    const g = createDialogueGraph('test', 'intro', nodes);
    expect(g.id).toBe('test');
    expect(g.start).toBe('intro');
    expect(g.nodes).toBe(nodes);
  });
});

describe('getNode', () => {
  const nodes: Record<string, DialogueNode> = {
    a: { kind: 'line', speaker: 'Alice', text: 'Hi', next: 'b' },
    b: { kind: 'end' },
  };
  const graph = createDialogueGraph('g1', 'a', nodes);

  test('returns existing node', () => {
    const node = getNode(graph, 'a');
    expect(node).toBeDefined();
    expect(node!.kind).toBe('line');
  });

  test('returns undefined for missing node', () => {
    expect(getNode(graph, 'missing')).toBeUndefined();
  });

  test('returns undefined for __proto__ (prototype-safe)', () => {
    expect(getNode(graph, '__proto__')).toBeUndefined();
  });

  test('returns undefined for constructor (prototype-safe)', () => {
    expect(getNode(graph, 'constructor')).toBeUndefined();
  });

  test('returns undefined for toString (prototype-safe)', () => {
    expect(getNode(graph, 'toString')).toBeUndefined();
  });
});
