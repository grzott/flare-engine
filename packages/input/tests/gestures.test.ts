import { describe, expect, it } from 'bun:test';
import type { SwipeEvent } from '../src/gestures.js';
import { GestureDetector } from '../src/gestures.js';

describe('GestureDetector', () => {
  it('detects a tap (short press, small movement)', () => {
    const g = new GestureDetector();
    const taps: { x: number; y: number }[] = [];
    g.onTap.add((pos) => taps.push(pos));

    g.pointerDown(100, 200);
    g.pointerUp(102, 201, 0.1); // Small movement, short time
    expect(taps).toHaveLength(1);
    expect(taps[0]).toEqual({ x: 102, y: 201 });
  });

  it('does not fire tap if movement too large', () => {
    const g = new GestureDetector();
    const taps: unknown[] = [];
    g.onTap.add((pos) => taps.push(pos));

    g.pointerDown(100, 200);
    g.pointerUp(200, 200, 0.1); // 100px movement
    expect(taps).toHaveLength(0);
  });

  it('does not fire tap if duration too long', () => {
    const g = new GestureDetector();
    const taps: unknown[] = [];
    g.onTap.add((pos) => taps.push(pos));

    g.pointerDown(100, 200);
    g.pointerUp(100, 200, 0.5); // Too long
    expect(taps).toHaveLength(0);
  });

  it('detects swipe right', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(100, 200);
    g.pointerUp(200, 200, 0.2); // 100px right, fast
    expect(swipes).toHaveLength(1);
    expect(swipes[0]?.direction).toBe('right');
  });

  it('detects swipe left', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(200, 200);
    g.pointerUp(100, 200, 0.2);
    expect(swipes[0]?.direction).toBe('left');
  });

  it('detects swipe up', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(200, 200);
    g.pointerUp(200, 100, 0.2);
    expect(swipes[0]?.direction).toBe('up');
  });

  it('detects swipe down', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(200, 200);
    g.pointerUp(200, 300, 0.2);
    expect(swipes[0]?.direction).toBe('down');
  });

  it('does not fire swipe if too slow', () => {
    const g = new GestureDetector();
    const swipes: unknown[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(100, 200);
    g.pointerUp(200, 200, 1.0); // Too slow
    expect(swipes).toHaveLength(0);
  });

  it('detects long press', () => {
    const g = new GestureDetector();
    const longPresses: { x: number; y: number }[] = [];
    g.onLongPress.add((pos) => longPresses.push(pos));

    g.pointerDown(100, 200);
    // Simulate holding for 0.6s
    g.update(0.3, 100, 200);
    expect(longPresses).toHaveLength(0);
    g.update(0.3, 100, 200);
    expect(longPresses).toHaveLength(1);
    expect(longPresses[0]).toEqual({ x: 100, y: 200 });
  });

  it('does not fire long press if finger moved', () => {
    const g = new GestureDetector();
    const longPresses: unknown[] = [];
    g.onLongPress.add((pos) => longPresses.push(pos));

    g.pointerDown(100, 200);
    g.update(0.6, 200, 200); // Moved 100px
    expect(longPresses).toHaveLength(0);
  });

  it('fires long press only once', () => {
    const g = new GestureDetector();
    const longPresses: unknown[] = [];
    g.onLongPress.add((pos) => longPresses.push(pos));

    g.pointerDown(100, 200);
    g.update(0.6, 100, 200);
    g.update(0.6, 100, 200);
    expect(longPresses).toHaveLength(1);
  });

  it('detects pinch', () => {
    const g = new GestureDetector();
    const pinches: { scale: number; center: { x: number; y: number } }[] = [];
    g.onPinch.add((e) => pinches.push(e));

    // Start pinch with 100px apart
    g.pinchUpdate({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(pinches).toHaveLength(0); // First call is baseline

    // Spread to 200px apart
    g.pinchUpdate({ x: -50, y: 0 }, { x: 150, y: 0 });
    expect(pinches).toHaveLength(1);
    expect(pinches[0]?.scale).toBeCloseTo(2.0);
    expect(pinches[0]?.center).toEqual({ x: 50, y: 0 });
  });

  it('pinchEnd resets pinch state', () => {
    const g = new GestureDetector();
    const pinches: unknown[] = [];
    g.onPinch.add((e) => pinches.push(e));

    g.pinchUpdate({ x: 0, y: 0 }, { x: 100, y: 0 });
    g.pinchEnd();

    // New pinch should start fresh
    g.pinchUpdate({ x: 0, y: 0 }, { x: 50, y: 0 });
    g.pinchUpdate({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(pinches).toHaveLength(1);
    expect((pinches[0] as { scale: number }).scale).toBeCloseTo(2.0);
  });

  it('custom config overrides defaults', () => {
    const g = new GestureDetector({
      tapMaxDuration: 1.0,
      tapMaxDistance: 50,
    });
    const taps: unknown[] = [];
    g.onTap.add((pos) => taps.push(pos));

    // This would fail with defaults (>0.3s, >20px)
    g.pointerDown(100, 200);
    g.pointerUp(130, 200, 0.8); // 30px, 0.8s
    expect(taps).toHaveLength(1);
  });

  it('a swipe reports its distance in px and its duration in seconds', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(100, 200);
    g.pointerUp(200, 200, 0.2);
    expect(swipes).toEqual([{ direction: 'right', distance: 100, duration: 0.2 }]);
  });

  it('a swipe without elapsedSinceDown reports the update()-accumulated duration', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(100, 200);
    g.update(0.125, 150, 200);
    g.update(0.125, 200, 200);
    g.pointerUp(200, 200);
    expect(swipes).toEqual([{ direction: 'right', distance: 100, duration: 0.25 }]);
  });

  describe('thresholds are inclusive', () => {
    function record(g: GestureDetector): { taps: unknown[]; swipes: SwipeEvent[] } {
      const taps: unknown[] = [];
      const swipes: SwipeEvent[] = [];
      g.onTap.add((pos) => taps.push(pos));
      g.onSwipe.add((e) => swipes.push(e));
      return { taps, swipes };
    }

    it('a release exactly tapMaxDistance (20px) away is a tap', () => {
      const g = new GestureDetector();
      const { taps, swipes } = record(g);
      g.pointerDown(100, 200);
      g.pointerUp(120, 200, 0.1);
      expect(taps).toEqual([{ x: 120, y: 200 }]);
      expect(swipes).toHaveLength(0);
    });

    it('a release exactly tapMaxDuration (0.3s) after the press is a tap', () => {
      const g = new GestureDetector();
      const { taps } = record(g);
      g.pointerDown(100, 200);
      g.pointerUp(100, 200, 0.3);
      expect(taps).toHaveLength(1);
    });

    it('a release exactly swipeMinDistance (50px) away is a swipe', () => {
      const g = new GestureDetector();
      const { taps, swipes } = record(g);
      g.pointerDown(100, 200);
      g.pointerUp(150, 200, 0.2);
      expect(swipes).toEqual([{ direction: 'right', distance: 50, duration: 0.2 }]);
      expect(taps).toHaveLength(0);
    });

    it('a release exactly swipeMaxDuration (0.4s) after the press is a swipe', () => {
      const g = new GestureDetector();
      const { swipes } = record(g);
      g.pointerDown(100, 200);
      g.pointerUp(200, 200, 0.4);
      expect(swipes).toHaveLength(1);
    });

    it('a hold of exactly longPressMinDuration (0.5s) is a long press', () => {
      const g = new GestureDetector();
      const longPresses: unknown[] = [];
      g.onLongPress.add((pos) => longPresses.push(pos));
      g.pointerDown(100, 200);
      g.update(0.5, 100, 200);
      expect(longPresses).toEqual([{ x: 100, y: 200 }]);
    });

    it('a hold exactly tapMaxDistance (20px) from the press is still a long press', () => {
      const g = new GestureDetector();
      const longPresses: unknown[] = [];
      g.onLongPress.add((pos) => longPresses.push(pos));
      g.pointerDown(100, 200);
      g.update(0.6, 100, 220);
      expect(longPresses).toEqual([{ x: 100, y: 220 }]);
    });
  });

  it('a release between tapMaxDistance and swipeMinDistance is neither a tap nor a swipe', () => {
    const g = new GestureDetector();
    const taps: unknown[] = [];
    const swipes: unknown[] = [];
    g.onTap.add((pos) => taps.push(pos));
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(100, 200);
    g.pointerUp(130, 200, 0.1); // 30px: too far for a tap, too short for a swipe
    expect(taps).toHaveLength(0);
    expect(swipes).toHaveLength(0);
  });

  it('a diagonal with equal horizontal and vertical travel reports the vertical direction', () => {
    const g = new GestureDetector();
    const swipes: SwipeEvent[] = [];
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerDown(100, 100);
    g.pointerUp(160, 160, 0.2);
    g.pointerDown(100, 100);
    g.pointerUp(40, 40, 0.2);
    expect(swipes.map((s) => s.direction)).toEqual(['down', 'up']);
  });

  it('pointerUp without a pointerDown emits nothing', () => {
    const g = new GestureDetector();
    const taps: unknown[] = [];
    const swipes: unknown[] = [];
    g.onTap.add((pos) => taps.push(pos));
    g.onSwipe.add((e) => swipes.push(e));

    g.pointerUp(0, 0, 0.1); // would be a tap from the default start position
    g.pointerUp(100, 0, 0.1); // would be a swipe from it
    expect(taps).toHaveLength(0);
    expect(swipes).toHaveLength(0);
  });

  it('a second pointerUp for one press emits nothing more', () => {
    const g = new GestureDetector();
    const taps: unknown[] = [];
    g.onTap.add((pos) => taps.push(pos));

    g.pointerDown(100, 200);
    g.pointerUp(100, 200, 0.1);
    g.pointerUp(100, 200, 0.1);
    expect(taps).toHaveLength(1);
  });

  it('longPressMinDuration overrides the default', () => {
    const short = new GestureDetector({ longPressMinDuration: 0.2 });
    const long = new GestureDetector({ longPressMinDuration: 1.0 });
    const shortPresses: unknown[] = [];
    const longPresses: unknown[] = [];
    short.onLongPress.add((pos) => shortPresses.push(pos));
    long.onLongPress.add((pos) => longPresses.push(pos));

    // 0.25s is below the 0.5s default and 0.75s is above it.
    short.pointerDown(100, 200);
    short.update(0.25, 100, 200);
    expect(shortPresses).toHaveLength(1);

    long.pointerDown(100, 200);
    long.update(0.75, 100, 200);
    expect(longPresses).toHaveLength(0);
  });

  it('swipeMinDistance overrides the default', () => {
    const near = new GestureDetector({ swipeMinDistance: 30 });
    const far = new GestureDetector({ swipeMinDistance: 200 });
    const nearSwipes: SwipeEvent[] = [];
    const farSwipes: SwipeEvent[] = [];
    near.onSwipe.add((e) => nearSwipes.push(e));
    far.onSwipe.add((e) => farSwipes.push(e));

    // 30px is below the 50px default and 100px is above it.
    near.pointerDown(100, 200);
    near.pointerUp(130, 200, 0.1);
    expect(nearSwipes).toHaveLength(1);

    far.pointerDown(100, 200);
    far.pointerUp(200, 200, 0.1);
    expect(farSwipes).toHaveLength(0);
  });

  it('swipeMaxDuration overrides the default', () => {
    const slow = new GestureDetector({ swipeMaxDuration: 1.0 });
    const fast = new GestureDetector({ swipeMaxDuration: 0.1 });
    const slowSwipes: SwipeEvent[] = [];
    const fastSwipes: SwipeEvent[] = [];
    slow.onSwipe.add((e) => slowSwipes.push(e));
    fast.onSwipe.add((e) => fastSwipes.push(e));

    // 0.45s is above the 0.4s default and 0.2s is below it.
    slow.pointerDown(100, 200);
    slow.pointerUp(200, 200, 0.45);
    expect(slowSwipes).toHaveLength(1);

    fast.pointerDown(100, 200);
    fast.pointerUp(200, 200, 0.2);
    expect(fastSwipes).toHaveLength(0);
  });

  // F052 — pointerUp used to time a press against the caller-supplied
  // `elapsedSinceDown` without checking whether `update()`'s own clock had
  // already fired a long press. Any config where tapMaxDuration >=
  // longPressMinDuration emits both onLongPress and onTap for one still
  // press with a perfectly consistent clock.
  describe('one press yields one gesture (F052)', () => {
    it('does not also fire a tap after a long press already fired for the same press', () => {
      const g = new GestureDetector({ tapMaxDuration: 1.0 }); // >= default longPressMinDuration 0.5
      const taps: unknown[] = [];
      const longPresses: unknown[] = [];
      g.onTap.add((pos) => taps.push(pos));
      g.onLongPress.add((pos) => longPresses.push(pos));

      g.pointerDown(100, 200);
      g.update(0.6, 100, 200); // no movement, crosses longPressMinDuration
      expect(longPresses).toHaveLength(1);

      g.pointerUp(100, 200, 0.6); // small movement, within tapMaxDuration too
      expect(taps).toHaveLength(0);
      expect(longPresses).toHaveLength(1);
    });

    it('does not also fire a swipe after a long press already fired for the same press', () => {
      const g = new GestureDetector({ swipeMaxDuration: 1.0 }); // >= default longPressMinDuration 0.5
      const swipes: unknown[] = [];
      const longPresses: unknown[] = [];
      g.onSwipe.add((e) => swipes.push(e));
      g.onLongPress.add((pos) => longPresses.push(pos));

      g.pointerDown(100, 200);
      g.update(0.3, 200, 200); // moved past tapMaxDistance so long press cannot fire yet
      g.update(0.3, 100, 200); // back near start, crosses longPressMinDuration at 0.6s total
      expect(longPresses).toHaveLength(1);

      g.pointerUp(200, 200, 0.6); // 100px fast move — would otherwise qualify as a swipe
      expect(swipes).toHaveLength(0);
    });

    it('an event-only host (no update() calls) still gets tap/swipe from elapsedSinceDown alone', () => {
      const g = new GestureDetector();
      const taps: unknown[] = [];
      g.onTap.add((pos) => taps.push(pos));

      g.pointerDown(100, 200);
      g.pointerUp(102, 201, 0.1); // never called update()
      expect(taps).toHaveLength(1);
    });

    it('omitting elapsedSinceDown uses the update()-driven clock', () => {
      const g = new GestureDetector();
      const taps: unknown[] = [];
      g.onTap.add((pos) => taps.push(pos));

      g.pointerDown(100, 200);
      g.update(0.1, 100, 200);
      g.pointerUp(102, 201); // no elapsedSinceDown — falls back to the 0.1s accumulated
      expect(taps).toHaveLength(1);
    });
  });
});
