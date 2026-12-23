import { describe, expect, it } from 'bun:test';
import type { AudioContextLike } from '../src/audio-manager.js';
import { type GestureTargetLike, resumeOnFirstGesture } from '../src/gesture-resume.js';
import { createRecordingContext, flush } from './support/audio-mocks.js';

interface RecordingTarget {
  target: GestureTargetLike;
  listeners: Map<string, Set<() => void>>;
  added: string[];
  removed: string[];
  /** Calls every listener of `type`. */
  fire(type: string): void;
  /** How many listeners are registered, over all types. */
  count(): number;
}

function createTarget(): RecordingTarget {
  const rig: RecordingTarget = {
    listeners: new Map(),
    added: [],
    removed: [],
    target: {
      addEventListener(type, listener) {
        rig.added.push(type);
        const set = rig.listeners.get(type) ?? new Set();
        set.add(listener);
        rig.listeners.set(type, set);
      },
      removeEventListener(type, listener) {
        rig.removed.push(type);
        rig.listeners.get(type)?.delete(listener);
      },
    },
    fire(type) {
      for (const listener of [...(rig.listeners.get(type) ?? [])]) listener();
    },
    count() {
      let n = 0;
      for (const set of rig.listeners.values()) n += set.size;
      return n;
    },
  };
  return rig;
}

describe('resumeOnFirstGesture', () => {
  it('does nothing on a running context', () => {
    const rig = createRecordingContext({ state: 'running' });
    const events = createTarget();

    const teardown = resumeOnFirstGesture(rig.ctx, events.target);

    expect(events.added).toEqual([]);
    teardown();
    expect(events.removed).toEqual([]);
    expect(rig.log).toEqual([]);
  });

  it('does nothing on a closed context', async () => {
    const rig = createRecordingContext();
    await rig.ctx.close();
    const events = createTarget();

    resumeOnFirstGesture(rig.ctx, events.target);

    expect(events.added).toEqual([]);
  });

  it('listens for a click, a tap and a key press on a suspended context', () => {
    const rig = createRecordingContext({ state: 'suspended' });
    const events = createTarget();

    resumeOnFirstGesture(rig.ctx, events.target);

    expect(events.added).toEqual(['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']);
    expect(rig.log).toEqual([]);
  });

  it('resumes the context on the first gesture and then stops listening', async () => {
    const rig = createRecordingContext({ state: 'suspended' });
    const events = createTarget();
    resumeOnFirstGesture(rig.ctx, events.target);

    events.fire('keydown');
    await flush();

    expect(rig.log).toEqual(['resume()']);
    expect(rig.ctx.state).toBe('running');
    expect(events.count()).toBe(0);
    expect([...events.removed].sort()).toEqual([...events.added].sort());
  });

  it('keeps listening when the gesture did not start the context', async () => {
    // A browser leaves `resume()` without effect for an event that is not a user activation.
    let resumes = 0;
    let state: AudioContextLike['state'] = 'suspended';
    const ctx: AudioContextLike = {
      ...createRecordingContext().ctx,
      get state() {
        return state;
      },
      async resume() {
        resumes++;
        if (resumes === 2) state = 'running';
      },
    };
    const events = createTarget();
    resumeOnFirstGesture(ctx, events.target);

    events.fire('pointerdown');
    await flush();
    expect(events.count()).toBe(5);

    events.fire('pointerup');
    await flush();
    expect(resumes).toBe(2);
    expect(events.count()).toBe(0);
  });

  it('keeps listening when resume rejects', async () => {
    const ctx: AudioContextLike = {
      ...createRecordingContext().ctx,
      state: 'suspended',
      resume: () => Promise.reject(new Error('NotAllowedError')),
    };
    const events = createTarget();
    resumeOnFirstGesture(ctx, events.target);

    events.fire('click');
    await flush();

    expect(events.count()).toBe(5);
  });

  it('stops listening without resuming when something else started the context', async () => {
    const rig = createRecordingContext({ state: 'suspended' });
    const events = createTarget();
    resumeOnFirstGesture(rig.ctx, events.target);
    await rig.ctx.resume();
    rig.log.length = 0;

    events.fire('click');

    expect(rig.log).toEqual([]);
    expect(events.count()).toBe(0);
  });

  it('returns a teardown that removes every listener, and can be called twice', () => {
    const rig = createRecordingContext({ state: 'suspended' });
    const events = createTarget();
    const teardown = resumeOnFirstGesture(rig.ctx, events.target);

    teardown();
    expect(events.count()).toBe(0);
    const removed = events.removed.length;
    teardown();

    expect(events.removed.length).toBe(removed);
    events.fire('click');
    expect(rig.log).toEqual([]);
  });

  it('does not resume for a gesture after teardown, even if a listener is still called', () => {
    const rig = createRecordingContext({ state: 'suspended' });
    const events = createTarget();
    const teardown = resumeOnFirstGesture(rig.ctx, events.target);
    const kept = [...(events.listeners.get('click') ?? [])];
    teardown();

    for (const listener of kept) listener();

    expect(rig.log).toEqual([]);
  });
});

// Compile-checked by `bun run typecheck:tests`: the DOM's event targets fit the argument.
export function domTargets(doc: Document, win: Window, el: HTMLElement): GestureTargetLike[] {
  return [doc, win, el];
}
