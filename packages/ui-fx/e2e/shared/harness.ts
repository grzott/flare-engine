import type { FlarePreset } from '@flare-engine/ui-fx/core';
import { modernScreenshotRasterizer, setWebRasterizer } from '@flare-engine/ui-fx/fx';
import { useSyncExternalStore } from 'react';
import { PRESET_CASES, type PresetCase } from './presets';

/** What `onFx` hands a fixture. Both entries export it as `FxEvent`. */
export interface FxEventLike {
  phase: 'start' | 'end';
  cause: 'enter' | 'exit' | 'play';
  finished: boolean;
}

/**
 * How a component's runs are checked.
 *
 * - `onFx`: the component takes `onFx`. It enters on mount and is then played through
 *   `useFlareFx().play()`; each run has to report `{ phase: 'end', finished: true }`.
 * - `lifecycle`: the component takes presets but no `onFx` (a list, a modal, a toaster, a
 *   tooltip). Its content has to be shown once the enter is over, and gone once the exit is.
 * - `mount`: as `lifecycle`, for a component nothing here can make exit (a `FlareItem` outside a
 *   list): only its enter is checked.
 */
export type Evidence = 'onFx' | 'lifecycle' | 'mount';

export interface CellSpec {
  /** The component's name, and the `data-testid` of its element or of its content. */
  component: string;
  evidence: Evidence;
}

/** Components that are mounted together. */
export interface GroupSpec {
  id: string;
  /** How many FX hosts are mounted while the group is: each has one canvas in the document. */
  hosts: number;
  cells: readonly CellSpec[];
}

export interface Stage {
  group: string;
  preset: PresetCase;
  /** `'exit'` asks a `lifecycle` component to take its content away. */
  step: 'enter' | 'exit';
}

export interface RunRecord {
  component: string;
  preset: string;
  run: 'enter' | 'play' | 'exit';
  evidence: Evidence;
  ok: boolean;
  /** Why the run failed, or empty. */
  detail: string;
  /** A snapshot overlay took the element over during the run: it was hidden at handoff. */
  overlay: boolean;
}

export interface Report {
  fixture: string;
  rasterizer: boolean;
  runs: RunRecord[];
  /** FX host canvases that were ever in the document. */
  hostCanvases: number;
  /** One per canvas that was given a WebGL context. */
  webgl: { host: boolean; contexts: number }[];
  /** How many hosts handed an element off to their overlay at least once. */
  hostsThatDrew: number;
  /** Failures that belong to no single run. */
  problems: string[];
}

export interface Harness {
  rasterizer: boolean;
  useStage(): Stage | null;
  /** The `onFx` of `component`. */
  onFx(component: string): (event: FxEventLike) => void;
  /** Hand over `useFlareFx().play` of `component`. Returns the function that takes it back. */
  registerPlay(component: string, play: (preset: FlarePreset) => Promise<boolean>): () => void;
  /** Play every preset on every cell of every group, then publish the report. */
  run(groups: readonly GroupSpec[]): Promise<void>;
}

const TIMEOUT_MS = 20_000;
// Past a preset's own length, for a `lifecycle` enter, which reports nothing.
const SETTLE_MS = 400;
const POLL_MS = 25;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const find = (component: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-testid="${component}"]`);

async function until(test: () => boolean): Promise<boolean> {
  const deadline = performance.now() + TIMEOUT_MS;
  while (performance.now() < deadline) {
    if (test()) return true;
    await sleep(POLL_MS);
  }
  return test();
}

/**
 * The component whose Flare element `el` is: the one that carries the test id itself, or whose
 * content, a direct child, does.
 */
function componentOf(el: HTMLElement): string | null {
  const own = el.getAttribute('data-testid');
  if (own !== null) return own;
  for (const child of el.children) {
    const id = child.getAttribute('data-testid');
    if (id !== null) return id;
  }
  return null;
}

interface Waiter {
  component: string;
  cause: FxEventLike['cause'];
  resolve(event: FxEventLike | null): void;
}

export function createHarness(fixture: string): Harness {
  const rasterizer = new URLSearchParams(location.search).get('rasterizer') === 'on';

  let stage: Stage | null = null;
  const listeners = new Set<() => void>();
  const setStage = (next: Stage | null): void => {
    stage = next;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const snapshot = (): Stage | null => stage;

  const waiters = new Set<Waiter>();
  const handlers = new Map<string, (event: FxEventLike) => void>();
  const plays = new Map<string, (preset: FlarePreset) => Promise<boolean>>();
  /** The components a snapshot overlay took over since the set was last cleared. */
  const handedOff = new Set<string>();

  const hostCanvases = new Set<HTMLCanvasElement>();
  const contexts = new Map<HTMLCanvasElement, Set<unknown>>();

  // A WebGL context is only ever made through `getContext`, so this sees every one of the page.
  const getContext = HTMLCanvasElement.prototype.getContext;
  function countingGetContext(this: HTMLCanvasElement, ...args: unknown[]): unknown {
    const context: unknown = Reflect.apply(getContext, this, args);
    const kind = args[0];
    if (context !== null && typeof kind === 'string' && kind.includes('webgl')) {
      let made = contexts.get(this);
      if (made === undefined) {
        made = new Set();
        contexts.set(this, made);
      }
      made.add(context);
    }
    return context;
  }
  Reflect.set(HTMLCanvasElement.prototype, 'getContext', countingGetContext);

  // The fixtures render no canvas of their own, so one in the document is a host's. A host hides
  // an element it has taken over through the element's inline `visibility`.
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof HTMLCanvasElement) hostCanvases.add(node);
      }
      const el = mutation.target;
      if (mutation.type !== 'attributes' || !(el instanceof HTMLElement)) continue;
      if (el.style.visibility !== 'hidden') continue;
      const component = componentOf(el);
      if (component !== null) handedOff.add(component);
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  });

  const ended = (component: string, cause: FxEventLike['cause']): Promise<FxEventLike | null> =>
    new Promise((resolve) => {
      const waiter: Waiter = {
        component,
        cause,
        resolve(event) {
          clearTimeout(timer);
          waiters.delete(waiter);
          resolve(event);
        },
      };
      const timer = setTimeout(() => waiter.resolve(null), TIMEOUT_MS);
      waiters.add(waiter);
    });

  const verdict = (event: FxEventLike | null): { ok: boolean; detail: string } => {
    if (event === null) return { ok: false, detail: `no onFx end within ${TIMEOUT_MS} ms` };
    if (!event.finished) return { ok: false, detail: 'onFx end reported finished=false' };
    return { ok: true, detail: '' };
  };

  async function shown(
    component: string,
    seconds: number,
  ): Promise<{ ok: boolean; detail: string }> {
    if (!(await until(() => find(component) !== null))) {
      return { ok: false, detail: `content not mounted within ${TIMEOUT_MS} ms` };
    }
    await sleep(seconds * 1000 + SETTLE_MS);
    const visible = await until(() => {
      const el = find(component);
      return el !== null && getComputedStyle(el).visibility === 'visible';
    });
    return visible
      ? { ok: true, detail: '' }
      : { ok: false, detail: `content not visible ${TIMEOUT_MS} ms after its enter` };
  }

  async function gone(component: string): Promise<{ ok: boolean; detail: string }> {
    return (await until(() => find(component) === null))
      ? { ok: true, detail: '' }
      : { ok: false, detail: `content still mounted ${TIMEOUT_MS} ms after its exit began` };
  }

  async function play(
    component: string,
    preset: FlarePreset,
  ): Promise<{ ok: boolean; detail: string }> {
    const start = plays.get(component);
    if (start === undefined) return { ok: false, detail: 'no useFlareFx().play registered' };
    const end = ended(component, 'play');
    const resolved = await Promise.race([start(preset), sleep(TIMEOUT_MS).then(() => null)]);
    const result = verdict(await end);
    if (result.ok && resolved !== true) {
      return { ok: false, detail: `play() resolved ${String(resolved)}` };
    }
    return result;
  }

  async function runStage(group: GroupSpec, preset: PresetCase, report: Report): Promise<number> {
    const record = (
      cell: CellSpec,
      run: RunRecord['run'],
      result: { ok: boolean; detail: string },
    ): void => {
      report.runs.push({
        component: cell.component,
        preset: preset.id,
        run,
        evidence: cell.evidence,
        ...result,
        overlay: handedOff.has(cell.component),
      });
    };
    let drew = 0;

    handedOff.clear();
    // Before the mount: an enter can end in the same task as the commit that starts it.
    const enters = group.cells.map((cell) =>
      cell.evidence === 'onFx'
        ? ended(cell.component, 'enter').then(verdict)
        : shown(cell.component, preset.seconds),
    );
    setStage({ group: group.id, preset, step: 'enter' });
    const entered = await Promise.all(enters);
    group.cells.forEach((cell, i) => {
      record(cell, 'enter', entered[i]!);
    });
    drew += handedOff.size;

    const canvases = document.querySelectorAll('canvas').length;
    if (canvases !== group.hosts) {
      report.problems.push(
        `${group.id}/${preset.id}: ${canvases} canvas(es) in the document for ${group.hosts} mounted FX host(s)`,
      );
    }

    handedOff.clear();
    const leaving = group.cells.filter((cell) => cell.evidence !== 'mount');
    const exits = leaving.map((cell) =>
      cell.evidence === 'onFx' ? play(cell.component, preset.preset) : null,
    );
    setStage({ group: group.id, preset, step: 'exit' });
    const left = await Promise.all(leaving.map((cell, i) => exits[i] ?? gone(cell.component)));
    leaving.forEach((cell, i) => {
      record(cell, cell.evidence === 'onFx' ? 'play' : 'exit', left[i]!);
    });
    drew += handedOff.size;

    setStage(null);
    for (const waiter of [...waiters]) waiter.resolve(null);
    await frame();
    await frame();
    return drew;
  }

  return {
    rasterizer,
    useStage: () => useSyncExternalStore(subscribe, snapshot, snapshot),
    onFx(component) {
      let handler = handlers.get(component);
      if (handler === undefined) {
        handler = (event) => {
          if (event.phase !== 'end') return;
          for (const waiter of [...waiters]) {
            if (waiter.component === component && waiter.cause === event.cause) {
              waiter.resolve(event);
            }
          }
        };
        handlers.set(component, handler);
      }
      return handler;
    },
    registerPlay(component, start) {
      plays.set(component, start);
      return () => {
        if (plays.get(component) === start) plays.delete(component);
      };
    },
    async run(groups) {
      const report: Report = {
        fixture,
        rasterizer,
        runs: [],
        hostCanvases: 0,
        webgl: [],
        hostsThatDrew: 0,
        problems: [],
      };
      try {
        if (rasterizer) setWebRasterizer(await modernScreenshotRasterizer());
        // A group with one host draws on the page's own, which every such group shares. A group
        // with more mounts the rest anew for each preset.
        let shared = false;
        for (const preset of PRESET_CASES) {
          for (const group of groups) {
            const drew = await runStage(group, preset, report);
            if (drew === 0) continue;
            if (group.hosts === 1) shared = true;
            else report.hostsThatDrew += group.hosts - 1;
          }
        }
        if (shared) report.hostsThatDrew += 1;
      } catch (error) {
        report.problems.push(`the fixture threw: ${String(error)}`);
      }
      report.hostCanvases = hostCanvases.size;
      for (const [canvas, made] of contexts) {
        report.webgl.push({ host: hostCanvases.has(canvas), contexts: made.size });
      }
      Reflect.set(window, '__FLARE_E2E__', report);
    },
  };
}
