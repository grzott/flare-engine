import { beforeEach, describe, expect, test } from 'bun:test';
import { createFocusManager } from '../src/focus.js';
import { createFocusKeyboardDriver } from '../src/focus-keyboard-driver.js';

describe('createFocusKeyboardDriver', () => {
  let pressed: Set<string>;
  const keys = { wasPressed: (c: string) => pressed.has(c) };

  beforeEach(() => {
    pressed = new Set<string>();
  });

  test('ArrowDown from null focus moves to first node; Tab advances to second', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('ArrowDown');
    driver.update();
    expect(mgr.getFocused()).toBe('a');

    pressed.clear();
    pressed.add('Tab');
    driver.update();
    expect(mgr.getFocused()).toBe('b');
  });

  test('ArrowUp from null focus moves to last node', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('ArrowUp');
    driver.update();
    expect(mgr.getFocused()).toBe('b');
  });

  test('Enter activates the focused node', () => {
    const mgr = createFocusManager();
    let hits = 0;
    mgr.register({
      id: 'a',
      tabIndex: 0,
      onActivate: () => {
        hits++;
      },
    });
    mgr.focusFirst();
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('Enter');
    driver.update();
    expect(hits).toBe(1);
  });

  test('Space activates the focused node', () => {
    const mgr = createFocusManager();
    let hits = 0;
    mgr.register({
      id: 'a',
      tabIndex: 0,
      onActivate: () => {
        hits++;
      },
    });
    mgr.focusFirst();
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('Space');
    driver.update();
    expect(hits).toBe(1);
  });

  test('no press leaves focus unchanged', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    mgr.focusFirst();
    const driver = createFocusKeyboardDriver(mgr, keys);

    driver.update();
    expect(mgr.getFocused()).toBe('a');
  });

  test('drives the reactive subscribe channel on move', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    const driver = createFocusKeyboardDriver(mgr, keys);

    const spy = { callCount: 0, lastId: null as string | null };
    mgr.subscribe((id) => {
      spy.lastId = id;
      spy.callCount++;
    });

    pressed.add('ArrowDown');
    driver.update();

    expect(spy.callCount).toBe(1);
    expect(spy.lastId).toBe('a');
  });

  test('activate leaves the subscribe channel silent (no notify)', () => {
    const mgr = createFocusManager();
    let hits = 0;
    mgr.register({
      id: 'a',
      tabIndex: 0,
      onActivate: () => {
        hits++;
      },
    });
    mgr.focusFirst();

    // subscribe AFTER focusFirst so the initial focus notify is not counted
    const spy = { callCount: 0 };
    mgr.subscribe(() => {
      spy.callCount++;
    });
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('Enter');
    driver.update();

    expect(hits).toBe(1);
    expect(spy.callCount).toBe(0);
  });

  test('ArrowRight moves to the next node', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    mgr.register({ id: 'c', tabIndex: 2 });
    mgr.focus('a');
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('ArrowRight');
    driver.update();
    expect(mgr.getFocused()).toBe('b');
  });

  test('ArrowLeft moves to the previous node', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    mgr.register({ id: 'c', tabIndex: 2 });
    mgr.focus('c');
    const driver = createFocusKeyboardDriver(mgr, keys);

    pressed.add('ArrowLeft');
    driver.update();
    expect(mgr.getFocused()).toBe('b');
  });

  describe('custom key options', () => {
    const custom = { next: ['KeyS'], prev: ['KeyW'], activate: ['KeyE'] };

    test('the custom codes drive next, prev and activate', () => {
      const mgr = createFocusManager();
      let hits = 0;
      mgr.register({ id: 'a', tabIndex: 0 });
      mgr.register({
        id: 'b',
        tabIndex: 1,
        onActivate: () => {
          hits++;
        },
      });
      mgr.register({ id: 'c', tabIndex: 2 });
      mgr.focus('a');
      const driver = createFocusKeyboardDriver(mgr, keys, custom);

      pressed.add('KeyS');
      driver.update();
      expect(mgr.getFocused()).toBe('b');

      pressed.clear();
      pressed.add('KeyE');
      driver.update();
      expect(hits).toBe(1);
      expect(mgr.getFocused()).toBe('b');

      pressed.clear();
      pressed.add('KeyW');
      driver.update();
      expect(mgr.getFocused()).toBe('a');
    });

    test('the default codes no longer drive the manager', () => {
      const mgr = createFocusManager();
      let hits = 0;
      mgr.register({ id: 'a', tabIndex: 0 });
      mgr.register({
        id: 'b',
        tabIndex: 1,
        onActivate: () => {
          hits++;
        },
      });
      mgr.register({ id: 'c', tabIndex: 2 });
      mgr.focus('b');
      const driver = createFocusKeyboardDriver(mgr, keys, custom);

      for (const code of ['ArrowDown', 'ArrowRight', 'Tab', 'ArrowUp', 'ArrowLeft']) {
        pressed.clear();
        pressed.add(code);
        driver.update();
        expect(mgr.getFocused()).toBe('b');
      }
      for (const code of ['Enter', 'Space']) {
        pressed.clear();
        pressed.add(code);
        driver.update();
        expect(hits).toBe(0);
      }
    });

    test('overriding one action leaves the other two on their defaults', () => {
      const mgr = createFocusManager();
      let hits = 0;
      mgr.register({ id: 'a', tabIndex: 0 });
      mgr.register({
        id: 'b',
        tabIndex: 1,
        onActivate: () => {
          hits++;
        },
      });
      mgr.register({ id: 'c', tabIndex: 2 });
      mgr.focus('a');
      const driver = createFocusKeyboardDriver(mgr, keys, { prev: ['KeyW'] });

      pressed.add('ArrowDown');
      driver.update();
      expect(mgr.getFocused()).toBe('b');

      pressed.clear();
      pressed.add('Enter');
      driver.update();
      expect(hits).toBe(1);

      pressed.clear();
      pressed.add('ArrowUp');
      driver.update();
      expect(mgr.getFocused()).toBe('b');

      pressed.clear();
      pressed.add('KeyW');
      driver.update();
      expect(mgr.getFocused()).toBe('a');
    });
  });

  describe('several keys pressed in one frame', () => {
    test('next beats prev: ArrowDown + ArrowUp moves exactly one step forward', () => {
      const mgr = createFocusManager();
      mgr.register({ id: 'a', tabIndex: 0 });
      mgr.register({ id: 'b', tabIndex: 1 });
      mgr.register({ id: 'c', tabIndex: 2 });
      mgr.focus('b');
      const driver = createFocusKeyboardDriver(mgr, keys);
      let moves = 0;
      mgr.subscribe(() => {
        moves++;
      });

      pressed.add('ArrowDown');
      pressed.add('ArrowUp');
      driver.update();

      // prev first would land on 'a'; running both would end back on 'b'.
      expect(mgr.getFocused()).toBe('c');
      expect(moves).toBe(1);
    });

    test('next beats activate: ArrowDown + Enter moves and does not activate', () => {
      const mgr = createFocusManager();
      const activated: string[] = [];
      for (const id of ['a', 'b', 'c']) {
        mgr.register({ id, tabIndex: 0, onActivate: () => activated.push(id) });
      }
      mgr.focus('a');
      const driver = createFocusKeyboardDriver(mgr, keys);

      pressed.add('ArrowDown');
      pressed.add('Enter');
      driver.update();

      expect(mgr.getFocused()).toBe('b');
      expect(activated).toEqual([]);
    });

    test('prev beats activate: ArrowUp + Enter moves and does not activate', () => {
      const mgr = createFocusManager();
      const activated: string[] = [];
      for (const id of ['a', 'b', 'c']) {
        mgr.register({ id, tabIndex: 0, onActivate: () => activated.push(id) });
      }
      mgr.focus('c');
      const driver = createFocusKeyboardDriver(mgr, keys);

      pressed.add('ArrowUp');
      pressed.add('Enter');
      driver.update();

      expect(mgr.getFocused()).toBe('b');
      expect(activated).toEqual([]);
    });
  });

  describe('Shift+Tab', () => {
    let held: Set<string>;
    const modifierKeys = {
      wasPressed: (c: string) => pressed.has(c),
      isDown: (c: string) => held.has(c),
    };

    beforeEach(() => {
      held = new Set<string>();
    });

    /** Nodes a, b, c with focus on b. */
    function threeNodes() {
      const mgr = createFocusManager();
      mgr.register({ id: 'a', tabIndex: 0 });
      mgr.register({ id: 'b', tabIndex: 1 });
      mgr.register({ id: 'c', tabIndex: 2 });
      mgr.focus('b');
      return mgr;
    }

    test.each(['ShiftLeft', 'ShiftRight'])(
      'Tab pressed while %s is held moves to the previous node',
      (shift) => {
        const mgr = threeNodes();
        const driver = createFocusKeyboardDriver(mgr, modifierKeys);

        held.add(shift);
        pressed.add('Tab');
        driver.update();

        expect(mgr.getFocused()).toBe('a');
      },
    );

    test('Tab with no Shift held still moves to the next node', () => {
      const mgr = threeNodes();
      const driver = createFocusKeyboardDriver(mgr, modifierKeys);

      pressed.add('Tab');
      driver.update();

      expect(mgr.getFocused()).toBe('c');
    });

    test('Shift+Tab moves exactly one step and does not activate', () => {
      const mgr = createFocusManager();
      const activated: string[] = [];
      for (const id of ['a', 'b', 'c']) {
        mgr.register({ id, tabIndex: 0, onActivate: () => activated.push(id) });
      }
      mgr.focus('c');
      const driver = createFocusKeyboardDriver(mgr, modifierKeys);
      let moves = 0;
      mgr.subscribe(() => {
        moves++;
      });

      held.add('ShiftLeft');
      pressed.add('Tab');
      pressed.add('Enter');
      driver.update();

      expect(mgr.getFocused()).toBe('b');
      expect(moves).toBe(1);
      expect(activated).toEqual([]);
    });

    test('Shift does not reverse the other next keys', () => {
      for (const code of ['ArrowDown', 'ArrowRight']) {
        const mgr = threeNodes();
        const driver = createFocusKeyboardDriver(mgr, modifierKeys);

        held.add('ShiftLeft');
        pressed.clear();
        pressed.add(code);
        driver.update();

        expect(mgr.getFocused()).toBe('c');
      }
    });

    test('a key source without isDown keeps Tab moving to the next node', () => {
      const mgr = threeNodes();
      const driver = createFocusKeyboardDriver(mgr, keys);

      pressed.add('ShiftLeft');
      pressed.add('Tab');
      driver.update();

      expect(mgr.getFocused()).toBe('c');
    });

    test('a custom next list: Shift reverses Tab only, not the other codes in it', () => {
      const mgr = threeNodes();
      const driver = createFocusKeyboardDriver(mgr, modifierKeys, { next: ['KeyS', 'Tab'] });

      held.add('ShiftRight');
      pressed.add('KeyS');
      driver.update();
      expect(mgr.getFocused()).toBe('c');

      pressed.clear();
      pressed.add('Tab');
      driver.update();
      expect(mgr.getFocused()).toBe('b');
    });

    test('a custom next list without Tab: Shift+Tab does nothing', () => {
      const mgr = threeNodes();
      const driver = createFocusKeyboardDriver(mgr, modifierKeys, { next: ['KeyS'] });

      held.add('ShiftLeft');
      pressed.add('Tab');
      driver.update();

      expect(mgr.getFocused()).toBe('b');
    });
  });
});
