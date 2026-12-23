import { describe, expect, test } from 'bun:test';
import { createRipplePool } from '../src/wave/wave-packet-pool.js';

describe('RipplePool', () => {
  test('emit then sample reads the crest height on the ring and nothing far ahead of it', () => {
    const rp = createRipplePool(8);
    rp.emit(0, 0, 0, 20, 100, 30, 2); // speed 100 px/s, wavelength 30
    // At t=1s the ring radius is 100. On it the height is the crest,
    // amp · e^(−age/life) / √(1 + R/320) = 20 · e^(−1/2) / √1.3125.
    expect(rp.heightAt(100, 0, 1)).toBeCloseTo(10.58847, 4);
    // 300 px ahead of the ring is over seven packet widths out, below the envelope cutoff.
    expect(rp.heightAt(400, 0, 1)).toBe(0);
  });

  test('a front born at a large clock value ages from that exact time', () => {
    // Seconds since the epoch: 32-bit floats are 128 s apart at this size.
    const born = 1700000037.3;
    const rp = createRipplePool(8);
    rp.emit(0, 0, born, 20, 100, 30, 2);
    expect(rp.heightAt(0, 0, born)).toBe(20);
    // The clock itself is only exact to 2.4e-7 s here, so the age is 1 s to 6 digits.
    expect(rp.heightAt(100, 0, born + 1)).toBeCloseTo(10.58847, 4);
    rp.prune(born + 9);
    expect(rp.count).toBe(1);
    rp.prune(born + 11);
    expect(rp.count).toBe(0);
  });

  test('the wavefront travels outward over time', () => {
    const rp = createRipplePool(8);
    rp.emit(0, 0, 0, 20, 100, 30, 5);
    // The disturbance at r=200 should arrive later (peak nearer t=2) than at r=100 (peak nearer t=1).
    const near = Math.abs(rp.heightAt(100, 0, 1));
    const nearLater = Math.abs(rp.heightAt(100, 0, 2)); // ring has moved past r=100
    const far = Math.abs(rp.heightAt(200, 0, 2)); // ring now near r=200
    expect(far).toBeGreaterThan(nearLater);
    expect(near).toBeGreaterThan(nearLater);
  });

  test('amplitude decays as the front ages', () => {
    const rp = createRipplePool(8);
    rp.emit(0, 0, 0, 20, 100, 30, 1); // short life → fast decay
    const young = Math.abs(rp.heightAt(100, 0, 1)); // age 1, on ring
    const old = Math.abs(rp.heightAt(300, 0, 3)); // age 3, on ring but much older/spread
    expect(young).toBeGreaterThan(old);
  });

  test('prune retires spent wavefronts', () => {
    const rp = createRipplePool(8);
    rp.emit(0, 0, 0, 20, 100, 30, 1);
    expect(rp.count).toBe(1);
    rp.prune(2); // age 2 < life·5 = 5 → still live
    expect(rp.count).toBe(1);
    rp.prune(10); // age 10 > 5 → retired
    expect(rp.count).toBe(0);
  });

  test('emitting past capacity keeps the pool exactly full', () => {
    const rp = createRipplePool(3);
    for (let i = 0; i < 10; i++) rp.emit(0, 0, i, 10, 100, 30, 5);
    expect(rp.count).toBe(3);
  });

  test('a full pool evicts the oldest front and keeps the newer ones', () => {
    // Origins are 1000 px apart and each ring is at most 300 px wide when sampled, so a point on
    // one ring is hundreds of px (many packet widths) from every other: its height is that one
    // front's crest, amp · e^(−age/life) / √(1 + R/320), or exactly 0 if the front is gone.
    const AGE1 = 7.1464; // 10 · e^(−1/5) / √(1 + 100/320)
    const AGE2 = 5.2584; // 10 · e^(−2/5) / √(1 + 200/320)
    const rp = createRipplePool(2);
    rp.emit(0, 0, 0, 10, 100, 30, 5); // A
    rp.emit(1000, 0, 1, 10, 100, 30, 5); // B
    expect(rp.heightAt(200, 0, 2)).toBeCloseTo(AGE2, 3); // A is live before the overflow

    rp.emit(0, 1000, 2, 10, 100, 30, 5); // C evicts A, the oldest
    expect(rp.count).toBe(2);
    expect(rp.heightAt(300, 0, 3)).toBe(0); // A's ring (age 3, R 300)
    expect(rp.heightAt(1200, 0, 3)).toBeCloseTo(AGE2, 3); // B's ring
    expect(rp.heightAt(0, 1100, 3)).toBeCloseTo(AGE1, 3); // C's ring

    // The oldest is now B in slot 1, not whatever sits in slot 0.
    rp.emit(1000, 1000, 3, 10, 100, 30, 5); // D evicts B
    expect(rp.count).toBe(2);
    expect(rp.heightAt(1300, 0, 4)).toBe(0); // B's ring (age 3, R 300)
    expect(rp.heightAt(0, 1200, 4)).toBeCloseTo(AGE2, 3); // C's ring
    expect(rp.heightAt(1000, 1100, 4)).toBeCloseTo(AGE1, 3); // D's ring
  });

  test('clear drops everything', () => {
    const rp = createRipplePool(4);
    rp.emit(0, 0, 0, 10, 100, 30, 5);
    rp.clear();
    expect(rp.count).toBe(0);
    expect(rp.heightAt(100, 0, 1)).toBe(0);
  });
});
