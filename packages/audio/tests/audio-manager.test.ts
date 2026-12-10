import { describe, expect, it } from 'bun:test';
import { AudioManager } from '../src/audio-manager.js';
import { createRecordingContext } from './support/audio-mocks.js';

describe('AudioManager', () => {
  it('starts uninitialized', () => {
    const mgr = new AudioManager();
    expect(mgr.state).toBe('uninitialized');
    expect(mgr.context).toBeNull();
    expect(mgr.currentTime).toBe(0);
  });

  it('initializes with factory', () => {
    const mgr = new AudioManager();
    mgr.init(() => createRecordingContext({ currentTime: 0.5 }).ctx);
    expect(mgr.state).toBe('running');
    expect(mgr.context).not.toBeNull();
    expect(mgr.currentTime).toBe(0.5);
  });

  it('ignores duplicate init calls', () => {
    const mgr = new AudioManager();
    const ctx1 = createRecordingContext().ctx;
    mgr.init(() => ctx1);
    const ctx2 = createRecordingContext().ctx;
    mgr.init(() => ctx2);
    expect(mgr.context).toBe(ctx1);
  });

  it('suspends and resumes', async () => {
    const mgr = new AudioManager();
    mgr.init(() => createRecordingContext().ctx);
    expect(mgr.state).toBe('running');

    await mgr.suspend();
    expect(mgr.state).toBe('suspended');

    await mgr.resume();
    expect(mgr.state).toBe('running');
  });

  it('suspend is no-op when already suspended', async () => {
    const mgr = new AudioManager();
    const rig = createRecordingContext({ state: 'suspended' });
    mgr.init(() => rig.ctx);
    await mgr.suspend();
    expect(rig.log).toEqual([]);
    expect(mgr.state).toBe('suspended');
  });

  it('resume is no-op when already running', async () => {
    const mgr = new AudioManager();
    const rig = createRecordingContext({ state: 'running' });
    mgr.init(() => rig.ctx);
    await mgr.resume();
    expect(rig.log).toEqual([]);
    expect(mgr.state).toBe('running');
  });

  it('closes the context', async () => {
    const mgr = new AudioManager();
    const rig = createRecordingContext();
    mgr.init(() => rig.ctx);
    await mgr.close();
    expect(rig.log).toEqual(['close()']);
    expect(rig.ctx.state).toBe('closed');
    expect(mgr.state).toBe('uninitialized');
    expect(mgr.context).toBeNull();
  });

  it('close is no-op when not initialized', async () => {
    const mgr = new AudioManager();
    await expect(mgr.close()).resolves.toBeUndefined();
    expect(mgr.state).toBe('uninitialized');
    expect(mgr.context).toBeNull();
  });
});
