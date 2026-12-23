import { beforeEach, expect, spyOn, test } from 'bun:test';
import { A11yManager } from '@flare-engine/a11y';
import { installRnMock } from '../support/mock-rn';

const rn = installRnMock();

// Loaded after the mock, so the module never reaches the real `react-native`.
const { nativeReducedMotionSource } = await import('../../src/native/reduced-motion');

/** Settles the `isReduceMotionEnabled()` call still in flight. */
let answer: { resolve(enabled: boolean): void; reject(error: Error): void } | null = null;

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  // Every source made here adds a listener of its own, and none ever removes it.
  rn.handlers.clear();
  answer = null;
  rn.reduceMotionAnswer = () =>
    new Promise((resolve, reject) => {
      answer = { resolve, reject };
    });
});

test('get() is false until the OS answers, then follows it', async () => {
  const source = nativeReducedMotionSource();
  const heard: boolean[] = [];
  source.subscribe((v) => heard.push(v));
  expect(source.get()).toBe(false);

  answer!.resolve(true);
  await tick();
  expect(source.get()).toBe(true);
  expect(heard).toEqual([true]);
});

test('reduceMotionChanged(true) updates get() and calls manager.setReducedMotion(true)', async () => {
  const manager = new A11yManager();
  const setReducedMotion = spyOn(manager, 'setReducedMotion');
  const source = nativeReducedMotionSource(manager);
  const heard: boolean[] = [];
  source.subscribe((v) => heard.push(v));
  answer!.resolve(false);
  await tick();
  expect(source.get()).toBe(false);

  rn.emit('reduceMotionChanged', true);
  expect(source.get()).toBe(true);
  expect(heard).toEqual([true]);
  expect(setReducedMotion).toHaveBeenLastCalledWith(true);
  expect(manager.reducedMotion).toBe(true);

  rn.emit('reduceMotionChanged', false);
  expect(source.get()).toBe(false);
  expect(heard).toEqual([true, false]);
  expect(manager.reducedMotion).toBe(false);
});

test('the first OS answer reaches the manager too', async () => {
  const manager = new A11yManager();
  nativeReducedMotionSource(manager);

  answer!.resolve(true);
  await tick();
  expect(manager.reducedMotion).toBe(true);
});

test('a change heard before the first answer lands is not overwritten by it', async () => {
  const source = nativeReducedMotionSource();
  rn.emit('reduceMotionChanged', true);

  answer!.resolve(false);
  await tick();
  expect(source.get()).toBe(true);
});

test('an unsubscribed callback hears nothing more', () => {
  const source = nativeReducedMotionSource();
  const heard: boolean[] = [];
  const unsubscribe = source.subscribe((v) => heard.push(v));

  rn.emit('reduceMotionChanged', true);
  unsubscribe();
  rn.emit('reduceMotionChanged', false);
  expect(heard).toEqual([true]);
  expect(source.get()).toBe(false);
});

test('a rejected OS read leaves motion unreduced and the listener live', async () => {
  const source = nativeReducedMotionSource();
  answer!.reject(new Error('no accessibility service'));
  await tick();
  expect(source.get()).toBe(false);

  rn.emit('reduceMotionChanged', true);
  expect(source.get()).toBe(true);
});

test('given the setting at launch, get() has it before the OS answers, then follows the OS', async () => {
  const source = nativeReducedMotionSource(undefined, true);
  const heard: boolean[] = [];
  source.subscribe((v) => heard.push(v));
  expect(source.get()).toBe(true);

  answer!.resolve(true);
  await tick();
  expect(source.get()).toBe(true);
  expect(heard).toEqual([]);

  rn.emit('reduceMotionChanged', false);
  expect(source.get()).toBe(false);
  expect(heard).toEqual([false]);
});

test('an OS answer that differs from the setting at launch wins', async () => {
  const source = nativeReducedMotionSource(undefined, true);
  answer!.resolve(false);
  await tick();
  expect(source.get()).toBe(false);
});

test('only reduceMotionChanged is listened for', () => {
  nativeReducedMotionSource();
  expect([...rn.handlers.keys()]).toEqual(['reduceMotionChanged']);
});
