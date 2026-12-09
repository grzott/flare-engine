import { describe, expect, it } from 'bun:test';
import type { CanvasLike } from '../src/renderer.js';
import { Renderer } from '../src/renderer.js';

function mockCanvas(): CanvasLike & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    save() {
      calls.push('save');
      return 0;
    },
    restore() {
      calls.push('restore');
    },
    translate(x: number, y: number) {
      calls.push(`translate(${x},${y})`);
    },
    scale(sx: number, sy: number) {
      calls.push(`scale(${sx},${sy})`);
    },
    rotate(rad: number, cx: number, cy: number) {
      calls.push(`rotate(${rad},${cx},${cy})`);
    },
    clear(color: number) {
      calls.push(`clear(${color})`);
    },
  };
}

describe('Renderer', () => {
  it('begin saves, then clears to opaque black; end restores once', () => {
    const r = new Renderer();
    const c = mockCanvas();
    r.setCanvas(c);

    r.begin();
    // 4278190080 = 0xFF000000, the default clear colour.
    expect(c.calls).toEqual(['save', 'clear(4278190080)']);

    r.end();
    expect(c.calls).toEqual(['save', 'clear(4278190080)', 'restore']);
  });

  it('inFrame is true only between begin and end', () => {
    const r = new Renderer();
    r.setCanvas(mockCanvas());
    expect(r.inFrame).toBe(false);

    r.begin();
    expect(r.inFrame).toBe(true);

    r.end();
    expect(r.inFrame).toBe(false);
  });

  it('begin with custom clear color', () => {
    const r = new Renderer();
    const c = mockCanvas();
    r.setCanvas(c);
    r.begin(0xff0000ff);
    expect(c.calls).toContain('clear(4278190335)');
    r.end();
  });

  it('throws if begin called twice', () => {
    const r = new Renderer();
    r.setCanvas(mockCanvas());
    r.begin();
    expect(() => r.begin()).toThrow('already in frame');
    r.end();
  });

  it('throws if end called without begin', () => {
    const r = new Renderer();
    r.setCanvas(mockCanvas());
    expect(() => r.end()).toThrow('without begin');
  });

  it('throws if canvas not set', () => {
    const r = new Renderer();
    expect(() => r.canvas).toThrow('no canvas set');
  });

  it('begin before setCanvas throws without entering a frame', () => {
    const r = new Renderer();
    expect(() => r.begin()).toThrow('no canvas set');
    expect(r.inFrame).toBe(false);

    r.setCanvas(mockCanvas());
    r.begin();
    expect(r.inFrame).toBe(true);
    r.end();
  });

  it('resets stats on begin', () => {
    const r = new Renderer();
    r.setCanvas(mockCanvas());

    r.begin();
    r.recordDrawCall();
    r.recordDrawCall();
    r.recordBatch();
    expect(r.stats.drawCalls).toBe(2);
    expect(r.stats.batchCount).toBe(1);
    r.end();

    r.begin();
    expect(r.stats.drawCalls).toBe(0);
    expect(r.stats.batchCount).toBe(0);
    r.end();
  });

  it('applyCamera transforms canvas correctly', () => {
    const r = new Renderer();
    const c = mockCanvas();
    r.setCanvas(c);
    r.begin();
    c.calls.length = 0; // Clear setup calls

    r.applyCamera(100, 50, 2, 0, 800, 600);
    expect(c.calls).toEqual([
      'translate(400,300)', // center
      'scale(2,2)', // zoom
      'translate(-100,-50)', // camera offset
    ]);
    r.end();
  });

  it('applyCamera rotates about the origin, between the zoom and the camera offset', () => {
    const r = new Renderer();
    const c = mockCanvas();
    r.setCanvas(c);
    r.begin();
    c.calls.length = 0;

    r.applyCamera(100, 50, 2, Math.PI / 2, 800, 600);
    expect(c.calls).toEqual([
      'translate(400,300)',
      'scale(2,2)',
      'rotate(-90,0,0)',
      'translate(-100,-50)',
    ]);
    r.end();
  });

  it('applyCamera converts rotation from radians to degrees', () => {
    let rotateDeg: number | null = null;
    const c: CanvasLike = {
      save: () => 0,
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: (deg) => {
        rotateDeg = deg;
      },
      clear: () => {},
    };
    const r = new Renderer();
    r.setCanvas(c);
    // Camera2D.rotation is radians; the CanvasLike contract is degrees. applyCamera
    // negates and converts, so π/2 rad → -90 deg (was -1.5708 before the fix).
    r.applyCamera(0, 0, 1, Math.PI / 2, 800, 600);
    expect(rotateDeg).toBeCloseTo(-90);
  });

  it('applyCamera skips rotate when rotation is 0', () => {
    let rotateCalled = false;
    const c: CanvasLike = {
      save: () => 0,
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {
        rotateCalled = true;
      },
      clear: () => {},
    };
    const r = new Renderer();
    r.setCanvas(c);
    r.applyCamera(0, 0, 1, 0, 800, 600);
    expect(rotateCalled).toBe(false);
  });
});
