import { afterEach, expect, test } from 'bun:test';
import { expectNotSameNode, expectSameNode, expectSameNodes, installDom } from './dom';

installDom();

const MAX_MESSAGE_BYTES = 1024;

afterEach(() => {
  document.body.replaceChildren();
});

const el = (tag: string, testId?: string): HTMLElement => {
  const node = document.createElement(tag);
  if (testId !== undefined) node.setAttribute('data-testid', testId);
  document.body.appendChild(node);
  return node;
};

/** The message `check` fails with. Fails itself, with a string, when `check` passes. */
const failureOf = (check: () => void): string => {
  try {
    check();
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw new Error('the check threw something that is not an Error');
  }
  throw new Error('the check passed');
};

const bytes = (text: string): number => new TextEncoder().encode(text).length;

test('the same node, null and undefined pass', () => {
  const a = el('div', 'a');
  expectSameNode(a, a);
  expectSameNode(null, null);
  expectSameNode(undefined, undefined);
  expectSameNode(document.body, document.body);
});

test('two different nodes fail with a short message that names both', () => {
  const message = failureOf(() => expectSameNode(el('div', 'first'), el('span', 'second')));
  expect(message).toContain('div[data-testid="first"]');
  expect(message).toContain('span[data-testid="second"]');
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('the failure carries text only', () => {
  let thrown: unknown;
  try {
    expectSameNode(el('div', 'first'), el('span', 'second'));
  } catch (error) {
    thrown = error;
  }
  // An own property holding a node would put the whole document back into the report.
  const held = Object.values(thrown as object).map((value) => typeof value);
  expect(held.filter((type) => type !== 'string')).toEqual([]);
});

test('a node against document.body stays short', () => {
  for (let i = 0; i < 200; i++) el('p', `filler-${i}`);
  const message = failureOf(() => expectSameNode(el('div', 'inner'), document.body));
  expect(message).toContain('div[data-testid="inner"]');
  expect(message).toContain('body');
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('a null or undefined actual fails by name', () => {
  const missing = failureOf(() => expectSameNode(null, el('div', 'wanted')));
  expect(missing).toContain('received: null');
  expect(missing).toContain('div[data-testid="wanted"]');
  expect(failureOf(() => expectSameNode(undefined, el('div', 'wanted')))).toContain(
    'received: undefined',
  );
  expect(failureOf(() => expectSameNode(undefined, null))).toContain('received: undefined');
});

test('a node where none is expected fails by name', () => {
  const message = failureOf(() => expectSameNode(el('div', 'stray'), null));
  expect(message).toContain('expected: null');
  expect(message).toContain('div[data-testid="stray"]');
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('a huge outerHTML is cut to 200 characters', () => {
  const huge = el('section', 'huge');
  huge.innerHTML = '<i>x</i>'.repeat(50_000);
  const other = el('section', 'other');
  other.innerHTML = '<b>y</b>'.repeat(50_000);
  expect(huge.outerHTML.length).toBeGreaterThan(400_000);

  const message = failureOf(() => expectSameNode(huge, other));
  expect(message).toContain('section[data-testid="huge"]');
  expect(message).toContain('section[data-testid="other"]');
  expect(message).toContain(`${huge.outerHTML.slice(0, 200)}…`);
  expect(message).not.toContain(huge.outerHTML.slice(0, 201));
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('a huge data-testid is cut too', () => {
  const message = failureOf(() => expectSameNode(el('div', 'a'.repeat(5000)), el('div', 'b')));
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('a node without a test id is named by its tag', () => {
  const message = failureOf(() => expectSameNode(el('canvas'), el('button', 'ok')));
  expect(message).toContain('received: canvas <canvas></canvas>');
});

test('text nodes and values that are not nodes are described, never printed', () => {
  const text = document.createTextNode('hello '.repeat(500));
  const fromText = failureOf(() => expectSameNode(text, el('div', 'a')));
  expect(fromText).toContain('#text');
  expect(bytes(fromText)).toBeLessThan(MAX_MESSAGE_BYTES);

  const holder = { node: el('div', 'held'), text: 'secret' };
  const fromObject = failureOf(() => expectSameNode(holder, el('div', 'a')));
  expect(fromObject).toContain('received: not a node (Object)');
  expect(fromObject).not.toContain('held');
  expect(failureOf(() => expectSameNode(7, el('div', 'a')))).toContain('not a node (number)');
});

test('a different node passes the negated check, the same one fails it', () => {
  const a = el('div', 'a');
  expectNotSameNode(el('div', 'b'), a);
  expectNotSameNode(null, a);
  const message = failureOf(() => expectNotSameNode(a, a));
  expect(message).toContain('div[data-testid="a"]');
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('lists with the same nodes in the same order pass', () => {
  const a = el('div', 'a');
  const b = el('div', 'b');
  expectSameNodes([a, b], [a, b]);
  expectSameNodes([], []);
  expectSameNodes(document.body.querySelectorAll('div'), [a, b]);
});

test('two different lists fail with a short message that names both nodes', () => {
  const a = el('div', 'a');
  const message = failureOf(() =>
    expectSameNodes([a, el('div', 'first')], [a, el('span', 'second')]),
  );
  expect(message).toContain('index 1');
  expect(message).toContain('div[data-testid="first"]');
  expect(message).toContain('span[data-testid="second"]');
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});

test('the same nodes in another order fail', () => {
  const a = el('div', 'a');
  const b = el('div', 'b');
  expect(failureOf(() => expectSameNodes([b, a], [a, b]))).toContain('index 0');
});

test('lists of different lengths fail with both lengths and the first odd node', () => {
  const a = el('div', 'a');
  const extra = failureOf(() => expectSameNodes([a, el('div', 'extra')], [a]));
  expect(extra).toContain('expected 1, received 2');
  expect(extra).toContain('expected: nothing');
  expect(extra).toContain('div[data-testid="extra"]');

  const short = failureOf(() => expectSameNodes([], [el('div', 'wanted')]));
  expect(short).toContain('expected 1, received 0');
  expect(short).toContain('div[data-testid="wanted"]');
  expect(short).toContain('received: nothing');
});

test('long lists of huge nodes still fail in under 1 KB', () => {
  const many = (prefix: string): HTMLElement[] =>
    Array.from({ length: 100 }, (_, i) => {
      const node = el('div', `${prefix}-${i}`);
      node.innerHTML = '<i>x</i>'.repeat(100);
      return node;
    });
  const message = failureOf(() => expectSameNodes(many('left'), many('right')));
  expect(message).toContain('div[data-testid="left-0"]');
  expect(message).toContain('div[data-testid="right-0"]');
  expect(bytes(message)).toBeLessThan(MAX_MESSAGE_BYTES);
});
