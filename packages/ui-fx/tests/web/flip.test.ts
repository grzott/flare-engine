import { beforeEach, expect, test } from 'bun:test';
import { flipReflow } from '../../src/web/flip';
import { expectSameNode, installDom } from '../support/dom';
import { installFakeAnimate } from '../support/fake-animate';

installDom();
const waapi = installFakeAnimate();

beforeEach(() => {
  waapi.reset();
});

test('flipReflow plays each moved child from where it was to where it is', () => {
  const container = document.createElement('div');
  const moved = document.createElement('div');
  const still = document.createElement('div');
  const added = document.createElement('div');
  container.append(moved, still, added);
  moved.getBoundingClientRect = () => new DOMRect(0, 40, 100, 40);
  still.getBoundingClientRect = () => new DOMRect(0, 80, 100, 40);
  added.getBoundingClientRect = () => new DOMRect(0, 120, 100, 40);

  const before = new Map<Element, DOMRect>([
    [moved, new DOMRect(10, 100, 100, 40)],
    [still, new DOMRect(0, 80, 100, 40)],
  ]);
  flipReflow(container, before, 0.2);

  expect(waapi.animations).toHaveLength(1);
  const flip = waapi.animations[0]!;
  expectSameNode(flip.target, moved);
  expect(flip.keyframes).toEqual([
    { transform: 'translate(10px, 60px)' },
    { transform: 'translate(0px, 0px)' },
  ]);
  expect(flip.options).toEqual({ duration: 200, easing: 'ease-out', composite: 'add' });
});

test('a second flipReflow replaces the one still running on a child', () => {
  const container = document.createElement('div');
  const child = document.createElement('div');
  container.append(child);
  let measuredWhileRunning = false;
  child.getBoundingClientRect = () => {
    measuredWhileRunning ||= waapi.liveOn(child).length > 0;
    return new DOMRect(0, 0, 100, 40);
  };

  flipReflow(container, new Map([[child, new DOMRect(0, 40, 100, 40)]]), 0.2);
  measuredWhileRunning = false;
  flipReflow(container, new Map([[child, new DOMRect(0, 20, 100, 40)]]), 0.2);

  // The first is cancelled before the child is measured, so its offset is not in the box.
  expect(measuredWhileRunning).toBe(false);
  expect(waapi.animations[0]!.calls).toEqual(['cancel']);
  expect(waapi.liveOn(child)).toHaveLength(1);
  expect(waapi.liveOn(child)[0]!.keyframes[0]).toEqual({ transform: 'translate(0px, 20px)' });
});
