import { jest } from 'bun:test';
import { act } from 'react';

/**
 * Moves bun's fake clock on by exactly `ms` and runs the timers that fall due, inside an `act`.
 * The file that calls it turns the fake timers on, with `jest.useFakeTimers()`, and off again.
 */
export const advance = (ms: number): void => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};
