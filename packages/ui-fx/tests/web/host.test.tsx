import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import type { CanvasKit } from 'canvaskit-wasm';
import { StrictMode } from 'react';
import { shaderEffect } from '../../src/core/custom';
import { disintegrate, dust, emerge, iris, shatter } from '../../src/core/presets';
import { EMERGE_SKSL, IRIS_SKSL } from '../../src/core/sksl';
import type { FxRuntime } from '../../src/runtime/contracts';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import type { WebEffects } from '../../src/web/fx-runtime';
import { ContextProbe } from '../support/context-probe';
import {
  expectSameNode,
  expectSameNodes,
  flushFrames,
  installDom,
  pendingFrameCount,
  type Rendered,
  render,
} from '../support/dom';
import { type MockKit, makeMockKit } from '../support/mock-kit';
import { settle, start } from '../support/run';
import { freshWebRuntime } from '../support/web-run';

installDom();

const real = await import('@flare-engine/render-web');
let loadedKit: MockKit = makeMockKit();
const loadCanvasKit = mock(
  (_wasmUrl: string): Promise<CanvasKit> => Promise.resolve(loadedKit.kit),
);
mock.module('@flare-engine/render-web', () => ({ ...real, loadCanvasKit }));

// Loaded after the mock, so the host never reaches the real loader.
let { FlareFxHost, WebFxHost } = await import('../../src/fx/web/host');
const { FlareProvider } = await import('../../src/dom/provider');

const warn = spyOn(console, 'warn').mockImplementation(() => {});

/** Every preset draws the whole capture as one sprite, for ever. */
const effects: WebEffects = () => ({
  sprites: () => 1,
  frame(run, pool) {
    pool.srcs[2] = run.image.width;
    pool.srcs[3] = run.image.height;
    pool.xforms[0] = 1;
    return true;
  },
});

const rendered: Rendered[] = [];
const canvases = (): HTMLCanvasElement[] => [...document.body.querySelectorAll('canvas')];

beforeEach(async () => {
  // The runtime warns of each kind of failure once per process and has no reset. Every test gets
  // a runtime module that has warned of nothing, so a warning count is the test's own.
  await freshWebRuntime('fx/web/host');
  ({ FlareFxHost, WebFxHost } = await import('../../src/fx/web/host'));
  loadedKit = makeMockKit();
  loadCanvasKit.mockClear();
  warn.mockClear();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
  Reflect.deleteProperty(globalThis, 'CanvasKit');
});

interface Mounted {
  fx: FxRuntime;
  ctx(): FlareContextValue;
  view: Rendered;
}

function mount(
  o: { strict?: boolean; canvasKit?: CanvasKit; wasmUrl?: string; noEffects?: boolean } = {},
): Mounted {
  let seen: FlareContextValue | null = null;
  const probe = (
    <ContextProbe
      onContext={(ctx) => {
        seen = ctx;
      }}
    />
  );
  const tree =
    o.noEffects === true ? (
      <FlareFxHost canvasKit={o.canvasKit} wasmUrl={o.wasmUrl}>
        {probe}
      </FlareFxHost>
    ) : (
      <WebFxHost canvasKit={o.canvasKit} wasmUrl={o.wasmUrl} effects={effects}>
        {probe}
      </WebFxHost>
    );
  const view = render(o.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
  rendered.push(view);
  const ctx = (): FlareContextValue => {
    if (seen === null) throw new Error('the probe never rendered');
    return seen;
  };
  const fx = ctx().fx;
  if (fx === null) throw new Error('the host provided no runtime');
  return { fx, ctx, view };
}

const unmount = (view: Rendered): void => {
  rendered.splice(rendered.indexOf(view), 1);
  view.unmount();
};

describe('FlareFxHost', () => {
  test('appends exactly one fixed canvas to body, which takes no pointer events', () => {
    const view = render(
      <FlareFxHost>
        <span data-testid="app" />
      </FlareFxHost>,
    );
    rendered.push(view);

    expect(view.container.querySelector('[data-testid="app"]')).not.toBeNull();
    expectSameNode(view.container.querySelector('canvas'), null);
    expect(canvases()).toHaveLength(1);
    const canvas = canvases()[0]!;
    expectSameNode(canvas.parentElement, document.body);
    expect(canvas.style.pointerEvents).toBe('none');
    expect(canvas.style.position).toBe('fixed');
    // happy-dom keeps '0'; a browser reads it back as '0px'.
    expect(Number.parseFloat(canvas.style.inset)).toBe(0);
    // The backing store is in device pixels, so the box has to be pinned to the viewport.
    expect(canvas.style.width).toBe('100%');
    expect(canvas.style.height).toBe('100%');
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
  });

  test('the canvas carries data-flare-fx, and a z-index one below the toaster and the tooltip', () => {
    rendered.push(render(<FlareFxHost />));

    const canvas = canvases()[0]!;
    expect(canvas.getAttribute('data-flare-fx')).toBe('');
    expectSameNodes(document.querySelectorAll('[data-flare-fx]'), [canvas]);
    expect(canvas.style.zIndex).toBe('2147483646');
  });

  test('a zIndex is the z-index of the canvas, 0 among them', () => {
    rendered.push(render(<FlareFxHost zIndex={40} />));
    rendered.push(render(<FlareFxHost zIndex={0} />));

    expect(canvases().map((canvas) => canvas.style.zIndex)).toEqual(['40', '0']);
  });

  test('StrictMode still leaves one canvas, and unmounting removes it', () => {
    const { view } = mount({ strict: true });
    expect(canvases()).toHaveLength(1);

    unmount(view);
    expect(canvases()).toHaveLength(0);
  });

  test('an idle host loads no CanvasKit and schedules no frame', async () => {
    mount({ wasmUrl: '/canvaskit.wasm' });
    await settle();
    await flushFrames(2);

    expect(loadCanvasKit).not.toHaveBeenCalled();
    expect(pendingFrameCount()).toBe(0);
  });

  test('provides the runtime and the nested-host factory, and keeps the rest of the context', () => {
    let seen: FlareContextValue | null = null;
    const view = render(
      <FlareProvider rtl>
        <FlareFxHost>
          <ContextProbe
            onContext={(ctx) => {
              seen = ctx;
            }}
          />
        </FlareFxHost>
      </FlareProvider>,
    );
    rendered.push(view);
    const ctx = seen as FlareContextValue | null;
    if (ctx === null) throw new Error('the probe never rendered');

    expect(typeof ctx.fx?.run).toBe('function');
    expect(typeof ctx.hostFactory).toBe('function');
    expect(typeof ctx.overlay).toBe('function');
    expect(ctx.rtl).toBe(true);
  });

  test('the runtime is the same object on every render', () => {
    const { fx, view } = mount({ wasmUrl: '/first.wasm' });
    const after: FlareContextValue[] = [];
    // A changed prop, so a runtime keyed on its props would be built again.
    view.rerender(
      <WebFxHost wasmUrl="/second.wasm" effects={effects}>
        <ContextProbe onContext={(ctx) => after.push(ctx)} />
      </WebFxHost>,
    );
    // The probe has to have rendered again, or this compares the first render with itself.
    expect(after.length).toBeGreaterThan(0);
    expect(after.at(-1)?.fx).toBe(fx);
  });

  test('the nested-host factory mounts a second canvas', () => {
    const { ctx } = mount();
    const factory = ctx().hostFactory;
    if (factory === null) throw new Error('no factory');
    rendered.push(render(factory()));

    expect(canvases()).toHaveLength(2);
  });

  test('the canvas of a nested host has data-flare-fx and the z-index of the host above it', () => {
    let seen: FlareContextValue | null = null;
    const probe = (
      <ContextProbe
        onContext={(ctx) => {
          seen = ctx;
        }}
      />
    );
    rendered.push(render(<FlareFxHost zIndex={40}>{probe}</FlareFxHost>));
    const factory = (seen as FlareContextValue | null)?.hostFactory;
    if (factory == null) throw new Error('no factory');
    rendered.push(render(factory()));

    expect(canvases().map((canvas) => canvas.style.zIndex)).toEqual(['40', '40']);
    expect(document.querySelectorAll('[data-flare-fx]')).toHaveLength(2);
  });

  test('the nested host wraps the children it is given, with a runtime of its own, and puts its canvas in the root it is given', () => {
    const { ctx, fx } = mount();
    const factory = ctx().hostFactory;
    if (factory === null) throw new Error('no factory');
    const root = document.createElement('dialog');
    document.body.appendChild(root);
    let inner: FlareContextValue | null = null;
    const probe = (
      <ContextProbe
        onContext={(seen) => {
          inner = seen;
        }}
      />
    );
    const nested = render(factory(probe, root));
    rendered.push(nested);
    const within = inner as FlareContextValue | null;
    if (within === null) throw new Error('the nested probe never rendered');

    expect(typeof within.fx?.run).toBe('function');
    expect(within.fx).not.toBe(fx);
    expectSameNodes(
      canvases().map((canvas) => canvas.parentElement),
      [document.body, root],
    );

    unmount(nested);
    expectSameNode(root.querySelector('canvas'), null);
    root.remove();
  });

  test('with no effect for a preset, the run falls back and no kit is loaded', async () => {
    let fx: FxRuntime | null = null;
    rendered.push(
      render(
        <WebFxHost wasmUrl="/canvaskit.wasm" effects={() => null}>
          <ContextProbe
            onContext={(ctx) => {
              fx = ctx.fx;
            }}
          />
        </WebFxHost>,
      ),
    );
    if (fx === null) throw new Error('no runtime');
    const { events } = start(fx, emerge({ variant: 'shader' }));
    await settle();

    expect(events).toEqual(['fallback']);
    expect(loadCanvasKit).not.toHaveBeenCalled();
  });

  test('plays the shader emerge with its own effect: a rect filled by the emerge shader', async () => {
    const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, emerge({ variant: 'shader' }));
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(loadedKit.effects).toEqual([EMERGE_SKSL]);
    expect(loadedKit.callsOf('drawRect')).toHaveLength(1);
    expect(loadedKit.callsOf('drawAtlas')).toHaveLength(0);
  });

  test('plays shatter with its own effect: a baked shard atlas', async () => {
    const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(loadedKit.offscreen).toHaveLength(1);
    expect(loadedKit.callsOf('drawAtlas')[0]?.args[0]).toBe(loadedKit.offscreen[0]?.snapshot);
  });

  test.each([
    ['disintegrate()', disintegrate()],
    ["shatter({ pattern: 'grid' })", shatter({ fragment: { pattern: 'grid' } })],
    ["shatter({ pattern: 'cells' })", shatter({ fragment: { pattern: 'cells' } })],
  ])(
    'plays %s, a rectangular mesh, as grains: pieces of the capture, with no bake',
    async (_name, preset) => {
      const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
      const { events } = start(fx, preset);
      await settle();
      await flushFrames(1);

      expect(events).toEqual(['handoff']);
      expect(loadedKit.offscreen).toHaveLength(0);
      expect(loadedKit.callsOf('drawAtlas')).toHaveLength(1);
    },
  );

  test("disintegrate({ pattern: 'triangles' }) is shards: it bakes", async () => {
    const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, disintegrate({ fragment: { pattern: 'triangles' } }));
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(loadedKit.offscreen).toHaveLength(1);
  });

  test('plays dust with its own effect: a rect filled by the dust shader', async () => {
    const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, dust());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(loadedKit.effects).toHaveLength(1);
    expect(loadedKit.callsOf('drawRect')).toHaveLength(1);
    expect(loadedKit.callsOf('drawAtlas')).toHaveLength(0);
  });

  test('plays iris with its own effect: a rect filled by the iris shader', async () => {
    const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, iris());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(loadedKit.effects).toEqual([IRIS_SKSL]);
    expect(loadedKit.callsOf('drawRect')).toHaveLength(1);
    expect(loadedKit.callsOf('drawAtlas')).toHaveLength(0);
  });

  test('plays a shaderEffect preset with its own effect: a rect filled by the SkSL of the preset', async () => {
    const sksl = `uniform shader image; uniform float u_progress; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy) * half(1.0 - u_progress); }`;
    const { fx } = mount({ noEffects: true, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, shaderEffect({ sksl }));
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(loadedKit.effects).toEqual([sksl]);
    expect(loadedKit.callsOf('drawRect')).toHaveLength(1);
    expect(loadedKit.callsOf('drawAtlas')).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('the CanvasKit a host draws with', () => {
  test('is the canvasKit prop when given', async () => {
    const prop = makeMockKit();
    Reflect.set(globalThis, 'CanvasKit', makeMockKit().kit);
    const { fx } = mount({ canvasKit: prop.kit, wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expectSameNodes(prop.surfaces, [canvases()[0]]);
    expect(prop.callsOf('drawAtlas')).toHaveLength(1);
    expect(loadCanvasKit).not.toHaveBeenCalled();
  });

  test('is globalThis.CanvasKit when there is one, and loadCanvasKit is not called', async () => {
    const global = makeMockKit();
    Reflect.set(globalThis, 'CanvasKit', global.kit);
    const { fx } = mount({ wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(global.callsOf('drawAtlas')).toHaveLength(1);
    expect(loadCanvasKit).not.toHaveBeenCalled();
  });

  test('is loaded from wasmUrl otherwise, on the first run', async () => {
    const { fx } = mount({ wasmUrl: '/canvaskit.wasm' });
    expect(loadCanvasKit).not.toHaveBeenCalled();

    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(loadCanvasKit.mock.calls).toEqual([['/canvaskit.wasm']]);
    expect(events).toEqual(['handoff']);
    expect(loadedKit.callsOf('drawAtlas')).toHaveLength(1);
  });

  test('a rejected loadCanvasKit makes the run fall back', async () => {
    loadCanvasKit.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    const { fx } = mount({ wasmUrl: '/canvaskit.wasm' });
    const { events, target } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('CanvasKit did not load: offline.'));
    expect(pendingFrameCount()).toBe(0);
  });

  test('loadCanvasKit rejecting with the number Infinity falls back, and the warning names the full binary', async () => {
    loadCanvasKit.mockImplementationOnce(() => Promise.reject(Number.POSITIVE_INFINITY));
    const { fx } = mount({ wasmUrl: '/canvaskit.wasm' });
    const { events } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('bin/full/canvaskit.wasm');
  });
});

describe('a prop of a mounted host that changes', () => {
  test('a wasmUrl given after the mount is what the next run loads from', async () => {
    const { fx, view } = mount();
    view.rerender(<WebFxHost wasmUrl="/canvaskit.wasm" effects={effects} />);

    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(loadCanvasKit.mock.calls).toEqual([['/canvaskit.wasm']]);
    expect(events).toEqual(['handoff']);
    expect(warn).not.toHaveBeenCalled();
  });

  test('a canvasKit given after the mount is what the next run draws with', async () => {
    const later = makeMockKit();
    const { fx, view } = mount();
    view.rerender(<WebFxHost canvasKit={later.kit} effects={effects} />);

    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(later.callsOf('drawAtlas')).toHaveLength(1);
    expect(loadCanvasKit).not.toHaveBeenCalled();
  });

  test('a zIndex given after the mount moves the canvas it has, and one taken away brings the default back', () => {
    const view = render(<FlareFxHost />);
    rendered.push(view);
    const canvas = canvases()[0]!;

    view.rerender(<FlareFxHost zIndex={7} />);
    expectSameNodes(canvases(), [canvas]);
    expect(canvas.style.zIndex).toBe('7');

    view.rerender(<FlareFxHost />);
    expect(canvas.style.zIndex).toBe('2147483646');
  });

  test('an effect table given after the mount is what the next run is played with', async () => {
    const kit = makeMockKit();
    const { fx, view } = mount({ canvasKit: kit.kit });
    view.rerender(<WebFxHost canvasKit={kit.kit} effects={() => null} />);

    const { events } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(kit.calls).toEqual([]);
  });
});

describe('a host that goes away', () => {
  test('ends a playing run unfinished', async () => {
    const { fx, view } = mount({ canvasKit: makeMockKit().kit });
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    unmount(view);

    expect(events).toEqual(['handoff', 'end:false']);
    expect(pendingFrameCount()).toBe(0);
  });

  test('a capture that lands afterwards draws nothing and ends unfinished', async () => {
    const kit = makeMockKit();
    const { fx, view } = mount({ canvasKit: kit.kit });
    const { target, events } = start(fx, shatter(), { deferCapture: true });
    await settle();

    unmount(view);
    target.landCaptures();
    await settle();

    expect(events).toEqual(['end:false']);
    expect(kit.calls).toEqual([]);
  });

  test('a run started afterwards ends unfinished, and appends no canvas', async () => {
    const { fx, view } = mount({ canvasKit: makeMockKit().kit });
    unmount(view);

    const { events, run } = start(fx, shatter());
    expect(events).toEqual([]);
    await settle();

    expect(events).toEqual(['end:false']);
    expect(run.cancel()).toBe(false);
    expect(canvases()).toHaveLength(0);
  });
});
