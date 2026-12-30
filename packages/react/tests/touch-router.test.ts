import { describe, expect, it } from 'bun:test';
import { InputManager } from '@flare-engine/input';
import { createCanvasFrame, createTouchRouter, type TouchControl } from '../src/touch-router.js';
import { androidGesture, type Rect, type Target, viewAt } from './support/android-touch.js';

// The canvas does not start at the page's corner, so a position read against the wrong view shows.
const CANVAS: Rect = { x: 10, y: 100, width: 400, height: 600 };
const STICK: Rect = { x: 30, y: 560, width: 100, height: 100 };
const BUTTON: Rect = { x: 331, y: 580, width: 60, height: 60 };

function setup(responderFirst = true) {
  const input = new InputManager();
  const frame = createCanvasFrame(viewAt(CANVAS), () => CANVAS.width);
  const router = createTouchRouter(input, frame);

  const control = (name: string, rect: Rect, exclusive: boolean) => {
    const calls: string[] = [];
    const made: TouchControl = {
      view: viewAt(rect),
      exclusive,
      down: (x, y) => calls.push(`${name} down ${x},${y}`),
      move: (x, y) => calls.push(`${name} move ${x},${y}`),
      up: () => calls.push(`${name} up`),
    };
    const remove = router.register(made);
    const target: Target = {
      rect,
      takesResponder: exclusive,
      onTouchStart: (e: { nativeEvent: Parameters<typeof router.claim>[1] }) => {
        if (e.nativeEvent.touches.length <= 1) router.claim(made, e.nativeEvent);
      },
    };
    return { calls, target, remove };
  };

  return {
    input,
    router,
    stick: control('stick', STICK, true),
    button: control('button', BUTTON, false),
    gesture: androidGesture(router, responderFirst),
    canvas: { rect: CANVAS } satisfies Target,
    touches: () => input.touches.map((t) => [t.id, t.position.x, t.position.y]),
  };
}

for (const responderFirst of [true, false]) {
  describe(`TouchRouter, ${responderFirst ? 'responder' : 'touch'} events first`, () => {
    it('presses the button while the stick is held, and keeps the stick when it lifts', () => {
      const { stick, button, gesture } = setup(responderFirst);

      gesture.press(0, 80, 610, stick.target);
      gesture.press(1, 341, 600);
      gesture.move(0, 110, 610);
      gesture.lift(1);
      gesture.move(0, 120, 610);
      gesture.lift(0);

      expect(button.calls).toEqual(['button down 10,20', 'button up']);
      expect(stick.calls).toEqual([
        'stick down 50,50',
        'stick move 80,50',
        'stick move 90,50',
        'stick up',
      ]);
    });

    it('moves the stick while the button is held, and presses the button once', () => {
      const { stick, button, gesture } = setup(responderFirst);

      gesture.press(0, 341, 600, button.target);
      gesture.press(1, 80, 610);
      gesture.move(1, 110, 610);
      gesture.lift(1);

      expect(stick.calls).toEqual(['stick down 50,50', 'stick move 80,50', 'stick up']);
      expect(button.calls).toEqual(['button down 10,20']);

      gesture.lift(0);

      expect(button.calls).toEqual(['button down 10,20', 'button up']);
    });

    it('reports a canvas touch beside a held stick, and not the finger on the stick', () => {
      const { stick, gesture, touches } = setup(responderFirst);

      gesture.press(0, 80, 610, stick.target);
      expect(touches()).toEqual([]);

      gesture.press(1, 210, 300);
      gesture.move(1, 220, 310);
      expect(touches()).toEqual([[1, 210, 210]]);

      gesture.lift(1);
      expect(touches()).toEqual([]);
      expect(stick.calls).toEqual(['stick down 50,50']);
    });

    it('reports canvas positions when the first finger landed on the button', () => {
      const { button, gesture, touches } = setup(responderFirst);

      gesture.press(0, 331, 600, button.target);
      gesture.press(1, 210, 300);

      expect(touches()).toEqual([
        [0, 321, 500],
        [1, 200, 200],
      ]);
    });

    it('moves the stick and presses the button while the canvas is held', () => {
      const { stick, button, canvas, gesture, touches } = setup(responderFirst);

      gesture.press(0, 210, 300, canvas);
      gesture.press(1, 80, 610);
      gesture.press(2, 341, 600);

      expect(stick.calls).toEqual(['stick down 50,50']);
      expect(button.calls).toEqual(['button down 10,20']);
      expect(touches().map(([id]) => id)).toEqual([0, 2]);

      gesture.lift(0);
      gesture.lift(2);
      gesture.lift(1);

      expect(stick.calls).toEqual(['stick down 50,50', 'stick up']);
      expect(button.calls).toEqual(['button down 10,20', 'button up']);
      expect(touches()).toEqual([]);
    });
  });
}

describe('TouchRouter', () => {
  it('leaves a held control alone when a second finger lands on it', () => {
    const { button, gesture } = setup();

    gesture.press(0, 341, 600, button.target);
    gesture.press(1, 351, 610);
    gesture.lift(1);

    expect(button.calls).toEqual(['button down 10,20']);
  });

  it('ignores a gesture that a view of the app took the responder for', () => {
    const { button, gesture, touches } = setup();

    gesture.press(0, 200, 200, { rect: CANVAS, takesResponder: true });
    gesture.press(1, 341, 600);

    expect(button.calls).toEqual([]);
    expect(touches()).toEqual([]);
  });

  it('releases everything when the system cancels the gesture', () => {
    const { stick, button, gesture, touches } = setup();

    gesture.press(0, 80, 610, stick.target);
    gesture.press(1, 341, 600);
    gesture.press(2, 210, 300);
    gesture.cancel();

    expect(stick.calls.at(-1)).toBe('stick up');
    expect(button.calls.at(-1)).toBe('button up');
    expect(touches()).toEqual([]);
  });

  it('lifts the canvas fingers when an ancestor takes the responder', () => {
    const { button, router, canvas, gesture, touches } = setup();

    gesture.press(0, 210, 300, canvas);
    gesture.press(1, 341, 600);
    router.onResponderTerminate();

    expect(touches()).toEqual([]);
    expect(button.calls).toEqual(['button down 10,20']);

    gesture.lift(1);
    expect(button.calls).toEqual(['button down 10,20', 'button up']);
  });

  it('sends nothing more to a control that was removed', () => {
    const { stick, button, gesture } = setup();

    gesture.press(0, 80, 610, stick.target);
    gesture.press(1, 341, 600);
    button.remove();
    gesture.lift(1);
    gesture.press(1, 341, 600);

    expect(button.calls).toEqual(['button down 10,20']);
  });

  it('clears the fingers of a gesture whose end was never reported', () => {
    const { button, canvas, gesture, touches } = setup();

    gesture.press(0, 341, 600, button.target);
    gesture.press(1, 210, 300);
    gesture.lose();
    gesture.press(0, 110, 200, canvas);

    expect(button.calls).toEqual(['button down 10,20', 'button up']);
    expect(touches()).toEqual([[0, 100, 100]]);
  });
});

describe('createCanvasFrame', () => {
  const touch = { pageX: 110, pageY: 200, locationX: 7, locationY: 8 } as never;

  it('counts from the canvas, in layout units when the canvas is scaled', () => {
    const frame = createCanvasFrame(viewAt({ x: 10, y: 100, width: 200, height: 300 }), () => 400);
    frame.measure();

    expect([frame.x(touch), frame.y(touch)]).toEqual([200, 200]);
  });

  it('falls back to locationX/Y for a canvas that cannot be measured', () => {
    const frame = createCanvasFrame({ current: null }, () => 400);
    frame.measure();

    expect([frame.x(touch), frame.y(touch)]).toEqual([7, 8]);
  });
});
