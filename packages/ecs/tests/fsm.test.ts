import { describe, expect, it } from 'bun:test';
import type { State } from '../src/fsm.js';
import { FSM } from '../src/fsm.js';

describe('FSM', () => {
  it('starts in given state and calls onEnter', () => {
    const log: string[] = [];
    const idle: State = { name: 'idle', onEnter: () => log.push('enter-idle') };
    const fsm = new FSM();
    fsm.addState(idle);
    fsm.start('idle');
    expect(fsm.current).toBe(idle);
    expect(log).toEqual(['enter-idle']);
  });

  it('transitions between states', () => {
    const log: string[] = [];
    const idle: State = {
      name: 'idle',
      onEnter: () => log.push('enter-idle'),
      onExit: () => log.push('exit-idle'),
    };
    const run: State = {
      name: 'run',
      onEnter: () => log.push('enter-run'),
      onExit: () => log.push('exit-run'),
    };

    const fsm = new FSM();
    fsm.addState(idle).addState(run);
    fsm.addTransition('idle', 'move', 'run');
    fsm.addTransition('run', 'stop', 'idle');

    fsm.start('idle');
    log.length = 0;

    fsm.trigger('move');
    expect(fsm.current).toBe(run);
    expect(log).toEqual(['exit-idle', 'enter-run']);

    log.length = 0;
    fsm.trigger('stop');
    expect(fsm.current).toBe(idle);
    expect(log).toEqual(['exit-run', 'enter-idle']);
  });

  it('a self-transition runs onExit then onEnter of the same state', () => {
    const log: string[] = [];
    const spin: State = {
      name: 'spin',
      onEnter: () => log.push('enter-spin'),
      onExit: () => log.push('exit-spin'),
    };
    const fsm = new FSM();
    fsm.addState(spin).addTransition('spin', 'again', 'spin');
    fsm.start('spin');
    log.length = 0;

    fsm.trigger('again');

    expect(fsm.current).toBe(spin);
    expect(log).toEqual(['exit-spin', 'enter-spin']);
  });

  it('ignores unknown triggers without running any hook', () => {
    const log: string[] = [];
    const idle: State = {
      name: 'idle',
      onEnter: () => log.push('enter-idle'),
      onExit: () => log.push('exit-idle'),
    };
    const fsm = new FSM();
    fsm.addState(idle);
    fsm.start('idle');
    log.length = 0;

    fsm.trigger('nonexistent');

    expect(fsm.current).toBe(idle);
    expect(log).toEqual([]);
  });

  it('trigger before start is a no-op', () => {
    const log: string[] = [];
    const fsm = new FSM();
    fsm.addState({ name: 'a', onExit: () => log.push('exit-a') });
    fsm.addState({ name: 'b', onEnter: () => log.push('enter-b') });
    fsm.addTransition('a', 'go', 'b');

    fsm.trigger('go');

    expect(fsm.current).toBeUndefined();
    expect(log).toEqual([]);
  });

  it('calls onUpdate on current state', () => {
    let totalDt = 0;
    const idle: State = {
      name: 'idle',
      onUpdate: (dt) => {
        totalDt += dt;
      },
    };
    const fsm = new FSM();
    fsm.addState(idle);
    fsm.start('idle');
    fsm.update(0.016);
    fsm.update(0.016);
    expect(totalDt).toBeCloseTo(0.032);
  });

  it('update before start is no-op', () => {
    const updated: number[] = [];
    const fsm = new FSM();
    fsm.addState({ name: 'idle', onUpdate: (dt) => updated.push(dt) });

    fsm.update(1);

    expect(fsm.current).toBeUndefined();
    expect(updated).toEqual([]);
  });

  it('passes context to state hooks', () => {
    interface Ctx {
      health: number;
    }
    const ctx: Ctx = { health: 100 };
    const alive: State<Ctx> = {
      name: 'alive',
      onUpdate: (dt, c) => {
        c.health -= dt * 10;
      },
    };
    const dead: State<Ctx> = {
      name: 'dead',
      onEnter: (c) => {
        c.health = 0;
      },
    };
    const fsm = new FSM(ctx);
    fsm.addState(alive).addState(dead);
    fsm.addTransition('alive', 'die', 'dead');
    fsm.start('alive');
    fsm.update(1);
    expect(ctx.health).toBe(90);
    fsm.trigger('die');
    expect(ctx.health).toBe(0);
  });

  it('passes the same context object to onEnter and onExit', () => {
    interface Ctx {
      tag: string;
    }
    const ctx: Ctx = { tag: 'ctx' };
    const hooks: string[] = [];
    const received: Ctx[] = [];
    const a: State<Ctx> = {
      name: 'a',
      onEnter: (c) => {
        hooks.push('enter-a');
        received.push(c);
      },
      onExit: (c) => {
        hooks.push('exit-a');
        received.push(c);
      },
    };
    const b: State<Ctx> = {
      name: 'b',
      onEnter: (c) => {
        hooks.push('enter-b');
        received.push(c);
      },
    };
    const fsm = new FSM(ctx);
    fsm.addState(a).addState(b).addTransition('a', 'go', 'b');

    fsm.start('a');
    fsm.trigger('go');

    expect(hooks).toEqual(['enter-a', 'exit-a', 'enter-b']);
    expect(received.length).toBe(3);
    for (const c of received) expect(c).toBe(ctx);
  });

  it('start with unknown state is no-op', () => {
    const fsm = new FSM();
    fsm.start('nope');
    expect(fsm.current).toBeUndefined();
  });

  it('trigger to unknown target state is no-op and does not run onExit', () => {
    const log: string[] = [];
    const idle: State = {
      name: 'idle',
      onEnter: () => log.push('enter-idle'),
      onExit: () => log.push('exit-idle'),
    };
    const fsm = new FSM();
    fsm.addState(idle);
    fsm.addTransition('idle', 'go', 'nonexistent');
    fsm.start('idle');
    log.length = 0;

    fsm.trigger('go');

    expect(fsm.current).toBe(idle);
    expect(log).toEqual([]);
  });

  it('supports chained addState/addTransition', () => {
    const fsm = new FSM();
    const result = fsm
      .addState({ name: 'a' })
      .addState({ name: 'b' })
      .addTransition('a', 'go', 'b');
    expect(result).toBe(fsm);
  });
});
