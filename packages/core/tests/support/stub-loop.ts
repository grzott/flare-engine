import { GameLoop } from '../../src/game-loop.js';

type FrameCallback = (time: number) => void;

/** A GameLoop whose frame requests go nowhere, so start() and stop() need no rAF. */
export function createStubbedLoop(): GameLoop {
  const loop = new GameLoop();
  loop.tick = () => 1;
  loop.cancelTick = () => {};
  return loop;
}

/**
 * Points the loop's frame requests at an array and returns it. Call an entry
 * with a timestamp in milliseconds to deliver that frame.
 */
export function captureFrameRequests(loop: GameLoop): FrameCallback[] {
  const callbacks: FrameCallback[] = [];
  loop.tick = (cb) => {
    callbacks.push(cb);
    return callbacks.length;
  };
  loop.cancelTick = () => {};
  return callbacks;
}
