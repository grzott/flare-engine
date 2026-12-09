import { describe, expect, it } from 'bun:test';
import { installGameViewMocks } from './support/game-view-mocks.js';

const rig = await installGameViewMocks();

function makeTouch(identifier: string, locationX: number, locationY: number) {
  return { identifier, locationX, locationY, pageX: locationX, pageY: locationY };
}

/** A grant or move event: the touch is both changed and still down. */
function touchEvent(identifier: string, locationX: number, locationY: number) {
  return {
    nativeEvent: {
      identifier,
      locationX,
      locationY,
      changedTouches: [makeTouch(identifier, locationX, locationY)],
      touches: [makeTouch(identifier, locationX, locationY)],
    },
  };
}

/** A release or terminate event: the touch is changed and no longer down. */
function releaseEvent(identifier: string, locationX: number, locationY: number) {
  return {
    nativeEvent: {
      identifier,
      locationX,
      locationY,
      changedTouches: [makeTouch(identifier, locationX, locationY)],
      touches: [],
    },
  };
}

type Responder = (e: unknown) => void;

function responder(name: string): Responder {
  const handler = rig.run.containerProps?.[name];
  expect(handler).toBeFunction();
  return handler as Responder;
}

describe('GameView — input wiring', () => {
  it('calls input.update() once per onLateUpdate tick', () => {
    rig.mount();
    const loop = rig.run.loop!;
    const input = rig.run.input!;

    loop.onLateUpdate._handler?.(0.016);
    loop.onLateUpdate._handler?.(0.016);

    expect(input.updateCalls).toBe(2);
    rig.unmount();
  });

  it('onResponderTerminate lifts the touch the OS took away', () => {
    rig.mount();
    const grant = responder('onResponderGrant');
    const terminate = responder('onResponderTerminate');

    grant(touchEvent('4', 30, 40));
    terminate(releaseEvent('4', 35, 45));

    expect(rig.run.input!.pointerUpCalls).toEqual([{ id: 4, x: 35, y: 45 }]);
    expect(rig.run.input!.touches).toEqual([]);
    rig.unmount();
  });
});

// ---------------------------------------------------------------------------
// Multi-touch routing through GameView's responder.
//
// GameView must route concurrent touches to InputManager with their real
// pointer identifiers, not a hardcoded id 0. Two simultaneous touches must
// produce two distinct entries in InputManager.touches, and releasing one
// must leave the other intact. The responder handlers are read from the
// container View's props.
// ---------------------------------------------------------------------------

describe('GameView — multi-touch routing', () => {
  it('onResponderGrant routes changedTouches to onPointerDown with real identifier', () => {
    rig.mount();
    const grant = responder('onResponderGrant');

    grant(touchEvent('5', 80, 120));

    expect(rig.run.input?.pointerDownCalls).toEqual([{ id: 5, x: 80, y: 120 }]);
    rig.unmount();
  });

  it('onResponderMove routes changedTouches to onPointerMove with real identifier', () => {
    rig.mount();
    const move = responder('onResponderMove');

    move(touchEvent('2', 40, 60));

    expect(rig.run.input?.pointerMoveCalls).toEqual([{ id: 2, x: 40, y: 60 }]);
    rig.unmount();
  });

  it('onResponderRelease routes changedTouches to onPointerUp with real identifier', () => {
    rig.mount();
    const release = responder('onResponderRelease');

    release(releaseEvent('3', 10, 20));

    expect(rig.run.input?.pointerUpCalls).toEqual([{ id: 3, x: 10, y: 20 }]);
    rig.unmount();
  });

  it('two concurrent touches produce distinct entries, not one collapsed entry', () => {
    rig.mount();
    const grant = responder('onResponderGrant');
    const move = responder('onResponderMove');

    grant(touchEvent('1', 50, 50));
    move(touchEvent('2', 200, 300));

    const input = rig.run.input!;
    expect(input.touches).toHaveLength(2);
    expect(input.touches.some((t) => t.id === 1)).toBe(true);
    expect(input.touches.some((t) => t.id === 2)).toBe(true);
    rig.unmount();
  });

  it('releasing one touch leaves the other intact', () => {
    rig.mount();
    const grant = responder('onResponderGrant');
    const move = responder('onResponderMove');
    const release = responder('onResponderRelease');

    grant(touchEvent('1', 50, 50));
    move(touchEvent('2', 200, 300));
    release(releaseEvent('1', 50, 50));

    const input = rig.run.input!;
    expect(input.touches).toHaveLength(1);
    expect(input.touches[0]?.id).toBe(2);
    rig.unmount();
  });

  it('falls back to primary event identifier when changedTouches is empty', () => {
    rig.mount();
    const grant = responder('onResponderGrant');
    grant({
      nativeEvent: {
        identifier: '7',
        locationX: 11,
        locationY: 22,
        changedTouches: [],
        touches: [],
      },
    });
    expect(rig.run.input?.pointerDownCalls).toEqual([{ id: 7, x: 11, y: 22 }]);
    rig.unmount();
  });
});
