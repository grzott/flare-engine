import { describe, expect, test } from 'bun:test';
import {
  attachKeyboardListeners,
  createKeyboard,
  isActionDown,
  type KeyBindings,
  type KeyboardEventLike,
  type KeyboardEventTargetLike,
  wasActionPressed,
  wasActionReleased,
} from '../src/keyboard.js';

describe('keyboard state', () => {
  test('keyDown sets the press edge and the held state', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');
    expect(kb.wasPressed('KeyW')).toBe(true);
    expect(kb.isDown('KeyW')).toBe(true);
    expect(kb.wasReleased('KeyW')).toBe(false);
  });

  test('reset clears the press edge and keeps the key held', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');
    kb.reset();
    expect(kb.wasPressed('KeyW')).toBe(false);
    expect(kb.isDown('KeyW')).toBe(true);
  });

  test('an OS auto-repeat keydown on a held key is not a new press', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');
    kb.reset();
    kb.keyDown('KeyW');
    expect(kb.wasPressed('KeyW')).toBe(false);
    expect(kb.isDown('KeyW')).toBe(true);
  });

  test('keyUp sets the release edge and drops the held state', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');
    kb.reset();
    kb.keyUp('KeyW');
    expect(kb.wasReleased('KeyW')).toBe(true);
    expect(kb.isDown('KeyW')).toBe(false);
  });

  test('reset clears the release edge', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');
    kb.reset();
    kb.keyUp('KeyW');
    kb.reset();
    expect(kb.wasReleased('KeyW')).toBe(false);
    expect(kb.isDown('KeyW')).toBe(false);
  });

  test('unknown code reads false without throwing', () => {
    const kb = createKeyboard();
    expect(kb.isDown('ArrowUp')).toBe(false);
    expect(kb.wasPressed('ArrowUp')).toBe(false);
    expect(kb.wasReleased('ArrowUp')).toBe(false);
  });

  test('blur clears held keys and emits release edges', () => {
    const kb = createKeyboard();

    kb.keyDown('KeyA');
    kb.keyDown('KeyS');
    kb.reset();

    kb.clear();

    expect(kb.isDown('KeyA')).toBe(false);
    expect(kb.isDown('KeyS')).toBe(false);
    expect(kb.wasReleased('KeyA')).toBe(true);
    expect(kb.wasReleased('KeyS')).toBe(true);

    // after next reset, quiescent
    kb.reset();
    expect(kb.wasReleased('KeyA')).toBe(false);
    expect(kb.wasReleased('KeyS')).toBe(false);
  });

  test('clear on already-released key emits no spurious edge', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyA');
    kb.keyUp('KeyA');
    kb.reset();

    // key is not held — clear should be a no-op for it
    kb.clear();
    expect(kb.wasReleased('KeyA')).toBe(false);
  });
});

describe('attachKeyboardListeners', () => {
  type Handler = (ev: KeyboardEventLike) => void;

  /**
   * A target that delivers events the way the DOM does: `dispatch` reaches only
   * the handlers currently registered, and a remove takes effect only when it
   * names the same reference that was added.
   */
  function createFakeTarget(): {
    target: KeyboardEventTargetLike;
    dispatch(type: string, code?: string): number;
    added: Map<string, Handler>;
    removed: Map<string, Handler>;
  } {
    const live = new Map<string, Set<Handler>>();
    const added = new Map<string, Handler>();
    const removed = new Map<string, Handler>();
    return {
      target: {
        addEventListener(type: string, h: Handler): void {
          added.set(type, h);
          const set = live.get(type) ?? new Set<Handler>();
          set.add(h);
          live.set(type, set);
        },
        removeEventListener(type: string, h: Handler): void {
          removed.set(type, h);
          live.get(type)?.delete(h);
        },
      },
      dispatch(type: string, code = ''): number {
        const handlers = [...(live.get(type) ?? [])];
        for (const h of handlers) h({ code, type });
        return handlers.length;
      },
      added,
      removed,
    };
  }

  test('registers one listener each for keydown, keyup and blur', () => {
    const fake = createFakeTarget();
    attachKeyboardListeners(createKeyboard(), fake.target);
    expect([...fake.added.keys()].sort()).toEqual(['blur', 'keydown', 'keyup']);
    expect(fake.dispatch('keydown', 'KeyW')).toBe(1);
    expect(fake.dispatch('keyup', 'KeyW')).toBe(1);
    expect(fake.dispatch('blur')).toBe(1);
  });

  test('a keydown event feeds a press', () => {
    const kb = createKeyboard();
    const fake = createFakeTarget();
    attachKeyboardListeners(kb, fake.target);
    fake.dispatch('keydown', 'KeyW');
    expect(kb.wasPressed('KeyW')).toBe(true);
    expect(kb.isDown('KeyW')).toBe(true);
  });

  test('a keyup event feeds a release', () => {
    const kb = createKeyboard();
    const fake = createFakeTarget();
    attachKeyboardListeners(kb, fake.target);
    fake.dispatch('keydown', 'KeyW');
    kb.reset();
    fake.dispatch('keyup', 'KeyW');
    expect(kb.wasReleased('KeyW')).toBe(true);
    expect(kb.isDown('KeyW')).toBe(false);
  });

  test('a blur event releases held keys', () => {
    const kb = createKeyboard();
    const fake = createFakeTarget();
    attachKeyboardListeners(kb, fake.target);
    kb.keyDown('KeyA');
    kb.reset();
    expect(kb.isDown('KeyA')).toBe(true);
    fake.dispatch('blur');
    expect(kb.isDown('KeyA')).toBe(false);
    expect(kb.wasReleased('KeyA')).toBe(true);
  });

  test('detach removes each listener by the reference it added', () => {
    const fake = createFakeTarget();
    const detach = attachKeyboardListeners(createKeyboard(), fake.target);
    detach();
    expect([...fake.removed.keys()].sort()).toEqual(['blur', 'keydown', 'keyup']);
    expect(fake.removed.get('keydown')).toBe(fake.added.get('keydown') as Handler);
    expect(fake.removed.get('keyup')).toBe(fake.added.get('keyup') as Handler);
    expect(fake.removed.get('blur')).toBe(fake.added.get('blur') as Handler);
  });

  test('events dispatched after detach do not reach the keyboard', () => {
    const kb = createKeyboard();
    const fake = createFakeTarget();
    const detach = attachKeyboardListeners(kb, fake.target);
    fake.dispatch('keydown', 'KeyA');
    kb.reset();
    detach();

    expect(fake.dispatch('keydown', 'KeyW')).toBe(0);
    expect(kb.isDown('KeyW')).toBe(false);
    expect(kb.wasPressed('KeyW')).toBe(false);

    expect(fake.dispatch('keyup', 'KeyA')).toBe(0);
    expect(kb.isDown('KeyA')).toBe(true);
    expect(kb.wasReleased('KeyA')).toBe(false);

    expect(fake.dispatch('blur')).toBe(0);
    expect(kb.isDown('KeyA')).toBe(true);
    expect(kb.wasReleased('KeyA')).toBe(false);
  });
});

describe('KeyBindings action resolver', () => {
  const b: KeyBindings = { jump: ['Space', 'KeyW'] };

  test('OR-reduces over bound codes', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');

    expect(wasActionPressed(kb, b, 'jump')).toBe(true);
    expect(isActionDown(kb, b, 'jump')).toBe(true);
  });

  test('unbound action returns false', () => {
    const kb = createKeyboard();
    kb.keyDown('KeyW');

    expect(isActionDown(kb, b, 'attack')).toBe(false);
    expect(wasActionPressed(kb, b, 'attack')).toBe(false);
    expect(wasActionReleased(kb, b, 'attack')).toBe(false);
  });

  test('isDown stays true while held', () => {
    const kb = createKeyboard();
    kb.keyDown('Space');
    kb.reset();

    expect(isActionDown(kb, b, 'jump')).toBe(true);
    expect(wasActionPressed(kb, b, 'jump')).toBe(false);
  });

  test('wasActionReleased fires only when the LAST held bound key lifts', () => {
    const kb = createKeyboard();

    kb.keyDown('Space');
    kb.keyDown('KeyW');
    kb.reset();

    // release Space — KeyW still held, action not released
    kb.keyUp('Space');
    expect(wasActionReleased(kb, b, 'jump')).toBe(false);

    kb.reset();

    // release KeyW — no bound key held, action released
    kb.keyUp('KeyW');
    expect(wasActionReleased(kb, b, 'jump')).toBe(true);

    // next frame — edge clears
    kb.reset();
    expect(wasActionReleased(kb, b, 'jump')).toBe(false);
  });

  test('wasActionReleased is vetoed by an EARLIER-index held key', () => {
    const kb = createKeyboard();

    kb.keyDown('Space'); // bound index 0
    kb.keyDown('KeyW'); // bound index 1
    kb.reset();

    // release the LATER-index key while the earlier one is still held —
    // an impl that inspected only the last bound code would wrongly fire
    kb.keyUp('KeyW');
    expect(wasActionReleased(kb, b, 'jump')).toBe(false);
  });
});
