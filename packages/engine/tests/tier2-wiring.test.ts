import { describe, expect, test } from 'bun:test';
import { EventEmitter } from '@flare-engine/events';
import { createTier2Wiring, type Tier2Providers, type Tier2Rule } from '../src/tier2-wiring.js';

type Events = {
  'zone-start': (zone: string) => void;
  'zone-complete': (zone: string, score: number) => void;
  'miniboss-defeated': (zone: string) => void;
};

function makeProviders() {
  const analyticsCalls: Array<{
    event: string;
    props?: Record<string, unknown>;
  }> = [];
  const leaderboardCalls: Array<{ id: string; score: number }> = [];
  const achievementUnlocks: string[] = [];

  const providers: Tier2Providers = {
    analytics: {
      track(event, props) {
        analyticsCalls.push({ event, props });
      },
    },
    leaderboards: {
      submitScore(id, score) {
        leaderboardCalls.push({ id, score });
      },
    },
    achievements: {
      unlock(id) {
        achievementUnlocks.push(id);
      },
    },
  };

  return { providers, analyticsCalls, leaderboardCalls, achievementUnlocks };
}

const ANALYTICS_RULE: Tier2Rule = {
  kind: 'analytics',
  event: 'zone-complete',
  map: (...args) => {
    const [zone, score] = args as [string, number];
    return { event: 'zone_complete', props: { zone, score } };
  },
};

const LEADERBOARD_RULE: Tier2Rule = {
  kind: 'leaderboard',
  event: 'zone-complete',
  map: (...args) => {
    const [zone, score] = args as [string, number];
    return { id: `zone_${zone}_high_score`, score };
  },
};

const ACHIEVEMENT_RULE: Tier2Rule = {
  kind: 'achievement',
  event: 'zone-complete',
  map: (...args) => {
    const [zone] = args as [string];
    if (zone === 'z1') return 'first_shard';
    if (zone === 'z8') return ['all_shards', 'complete'];
    return null;
  },
};

describe('createTier2Wiring', () => {
  test('an analytics rule tracks its mapped event and props', () => {
    const emitter = new EventEmitter<Events>();
    const { providers, analyticsCalls, leaderboardCalls, achievementUnlocks } = makeProviders();
    createTier2Wiring({ events: emitter, providers, rules: [ANALYTICS_RULE] });

    emitter.emit('zone-complete', 'z1', 12_345);
    emitter.emit('zone-complete', 'z8', 99_999);

    expect(analyticsCalls).toEqual([
      { event: 'zone_complete', props: { zone: 'z1', score: 12_345 } },
      { event: 'zone_complete', props: { zone: 'z8', score: 99_999 } },
    ]);
    expect(leaderboardCalls).toEqual([]);
    expect(achievementUnlocks).toEqual([]);
  });

  test('a leaderboard rule submits its mapped id and score', () => {
    const emitter = new EventEmitter<Events>();
    const { providers, analyticsCalls, leaderboardCalls, achievementUnlocks } = makeProviders();
    createTier2Wiring({ events: emitter, providers, rules: [LEADERBOARD_RULE] });

    emitter.emit('zone-complete', 'z1', 12_345);
    emitter.emit('zone-complete', 'z8', 99_999);

    expect(leaderboardCalls).toEqual([
      { id: 'zone_z1_high_score', score: 12_345 },
      { id: 'zone_z8_high_score', score: 99_999 },
    ]);
    expect(analyticsCalls).toEqual([]);
    expect(achievementUnlocks).toEqual([]);
  });

  test('an achievement rule unlocks a single id', () => {
    const emitter = new EventEmitter<Events>();
    const { providers, achievementUnlocks } = makeProviders();
    createTier2Wiring({ events: emitter, providers, rules: [ACHIEVEMENT_RULE] });

    emitter.emit('zone-complete', 'z1', 12_345);

    expect(achievementUnlocks).toEqual(['first_shard']);
  });

  test('an achievement rule unlocks every id of an array, in order', () => {
    const emitter = new EventEmitter<Events>();
    const { providers, achievementUnlocks } = makeProviders();
    createTier2Wiring({ events: emitter, providers, rules: [ACHIEVEMENT_RULE] });

    emitter.emit('zone-complete', 'z8', 99_999);

    expect(achievementUnlocks).toEqual(['all_shards', 'complete']);
  });

  test('every rule on one event dispatches to its own provider', () => {
    const emitter = new EventEmitter<Events>();
    const { providers, analyticsCalls, leaderboardCalls, achievementUnlocks } = makeProviders();
    createTier2Wiring({
      events: emitter,
      providers,
      rules: [ANALYTICS_RULE, LEADERBOARD_RULE, ACHIEVEMENT_RULE],
    });

    emitter.emit('zone-complete', 'z1', 12_345);

    expect(analyticsCalls).toEqual([
      { event: 'zone_complete', props: { zone: 'z1', score: 12_345 } },
    ]);
    expect(leaderboardCalls).toEqual([{ id: 'zone_z1_high_score', score: 12_345 }]);
    expect(achievementUnlocks).toEqual(['first_shard']);
  });

  test('the returned unsubscribe stops every rule, not only the first', () => {
    const emitter = new EventEmitter<Events>();
    const { providers, analyticsCalls, leaderboardCalls, achievementUnlocks } = makeProviders();
    const unsub = createTier2Wiring({
      events: emitter,
      providers,
      rules: [ANALYTICS_RULE, LEADERBOARD_RULE, ACHIEVEMENT_RULE],
    });

    emitter.emit('zone-complete', 'z1', 12_345);
    unsub();
    emitter.emit('zone-complete', 'z1', 1);

    expect(analyticsCalls.length).toBe(1);
    expect(leaderboardCalls.length).toBe(1);
    expect(achievementUnlocks.length).toBe(1);
  });

  describe('a rule whose map returns null dispatches nothing', () => {
    test('analytics', () => {
      const emitter = new EventEmitter<Events>();
      const { providers, analyticsCalls } = makeProviders();
      createTier2Wiring({
        events: emitter,
        providers,
        rules: [{ kind: 'analytics', event: 'zone-start', map: () => null }],
      });

      emitter.emit('zone-start', 'z1');

      expect(analyticsCalls).toEqual([]);
    });

    test('leaderboard', () => {
      const emitter = new EventEmitter<Events>();
      const { providers, leaderboardCalls } = makeProviders();
      createTier2Wiring({
        events: emitter,
        providers,
        rules: [{ kind: 'leaderboard', event: 'zone-start', map: () => null }],
      });

      expect(() => emitter.emit('zone-start', 'z1')).not.toThrow();
      expect(leaderboardCalls).toEqual([]);
    });

    test('achievement', () => {
      const emitter = new EventEmitter<Events>();
      const { providers, achievementUnlocks } = makeProviders();
      createTier2Wiring({ events: emitter, providers, rules: [ACHIEVEMENT_RULE] });

      // ACHIEVEMENT_RULE maps any zone other than z1 and z8 to null.
      expect(() => emitter.emit('zone-complete', 'z4', 5_000)).not.toThrow();
      expect(achievementUnlocks).toEqual([]);
    });
  });

  describe('a rule whose provider is missing never subscribes', () => {
    // The map counts its calls: with no provider the rule must not even listen.
    test('analytics', () => {
      const emitter = new EventEmitter<Events>();
      const { providers, analyticsCalls } = makeProviders();
      const { analytics: _dropped, ...rest } = providers;
      let mapped = 0;
      createTier2Wiring({
        events: emitter,
        providers: rest,
        rules: [
          {
            kind: 'analytics',
            event: 'zone-start',
            map: (...args) => {
              mapped++;
              return { event: 'x', props: { zone: args[0] } };
            },
          },
        ],
      });

      emitter.emit('zone-start', 'z1');

      expect(mapped).toBe(0);
      expect(analyticsCalls).toEqual([]);
    });

    test('leaderboard', () => {
      const emitter = new EventEmitter<Events>();
      const { providers, leaderboardCalls } = makeProviders();
      const { leaderboards: _dropped, ...rest } = providers;
      let mapped = 0;
      createTier2Wiring({
        events: emitter,
        providers: rest,
        rules: [
          {
            kind: 'leaderboard',
            event: 'zone-start',
            map: () => {
              mapped++;
              return { id: 'x', score: 1 };
            },
          },
        ],
      });

      expect(() => emitter.emit('zone-start', 'z1')).not.toThrow();
      expect(mapped).toBe(0);
      expect(leaderboardCalls).toEqual([]);
    });

    test('achievement', () => {
      const emitter = new EventEmitter<Events>();
      const { providers, achievementUnlocks } = makeProviders();
      const { achievements: _dropped, ...rest } = providers;
      let mapped = 0;
      createTier2Wiring({
        events: emitter,
        providers: rest,
        rules: [
          {
            kind: 'achievement',
            event: 'zone-start',
            map: () => {
              mapped++;
              return 'x';
            },
          },
        ],
      });

      expect(() => emitter.emit('zone-start', 'z1')).not.toThrow();
      expect(mapped).toBe(0);
      expect(achievementUnlocks).toEqual([]);
    });
  });

  describe('a provider call that rejects is reported, not left as an unhandled rejection', () => {
    /** Emit through a wiring whose providers reject, and collect what reaches each sink. */
    async function emitWithRejectingProviders(
      rule: Tier2Rule,
      zone: string,
    ): Promise<{ unhandled: unknown[]; reported: unknown[][] }> {
      const unhandled: unknown[] = [];
      const reported: unknown[][] = [];
      const onUnhandled = (reason: unknown): void => {
        unhandled.push(reason);
      };
      const consoleError = console.error;
      console.error = (...args: unknown[]): void => {
        reported.push(args);
      };
      process.on('unhandledRejection', onUnhandled);
      try {
        const emitter = new EventEmitter<Events>();
        createTier2Wiring({
          events: emitter,
          providers: {
            analytics: { track: (event) => Promise.reject(new Error(`track ${event}`)) },
            leaderboards: { submitScore: (id) => Promise.reject(new Error(`submit ${id}`)) },
            achievements: { unlock: (id) => Promise.reject(new Error(`unlock ${id}`)) },
          },
          rules: [rule],
        });
        emitter.emit('zone-complete', zone, 1);
        // Unhandled rejections are raised after the microtask queue drains.
        await new Promise((resolve) => setTimeout(resolve, 20));
      } finally {
        process.off('unhandledRejection', onUnhandled);
        console.error = consoleError;
      }
      return { unhandled, reported };
    }

    function reportedErrors(reported: unknown[][]): string[] {
      return reported.map((args) => {
        const error = args.find((arg) => arg instanceof Error);
        return error instanceof Error ? error.message : 'no error passed';
      });
    }

    test('analytics', async () => {
      const { unhandled, reported } = await emitWithRejectingProviders(ANALYTICS_RULE, 'z1');

      expect(unhandled).toEqual([]);
      expect(reportedErrors(reported)).toEqual(['track zone_complete']);
      expect(String(reported[0]?.[0])).toContain('analytics.track');
    });

    test('leaderboard', async () => {
      const { unhandled, reported } = await emitWithRejectingProviders(LEADERBOARD_RULE, 'z1');

      expect(unhandled).toEqual([]);
      expect(reportedErrors(reported)).toEqual(['submit zone_z1_high_score']);
      expect(String(reported[0]?.[0])).toContain('leaderboards.submitScore');
    });

    test('achievement, single id', async () => {
      const { unhandled, reported } = await emitWithRejectingProviders(ACHIEVEMENT_RULE, 'z1');

      expect(unhandled).toEqual([]);
      expect(reportedErrors(reported)).toEqual(['unlock first_shard']);
      expect(String(reported[0]?.[0])).toContain('achievements.unlock');
    });

    test('achievement, every id of an array', async () => {
      const { unhandled, reported } = await emitWithRejectingProviders(ACHIEVEMENT_RULE, 'z8');

      expect(unhandled).toEqual([]);
      expect(reportedErrors(reported)).toEqual(['unlock all_shards', 'unlock complete']);
    });
  });

  test('a provider that resolves or returns nothing reports no error', async () => {
    const reported: unknown[][] = [];
    const consoleError = console.error;
    console.error = (...args: unknown[]): void => {
      reported.push(args);
    };
    try {
      const emitter = new EventEmitter<Events>();
      createTier2Wiring({
        events: emitter,
        providers: {
          analytics: { track: () => Promise.resolve() },
          leaderboards: { submitScore: () => {} },
          achievements: { unlock: () => Promise.resolve() },
        },
        rules: [ANALYTICS_RULE, LEADERBOARD_RULE, ACHIEVEMENT_RULE],
      });
      emitter.emit('zone-complete', 'z8', 1);
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      console.error = consoleError;
    }

    expect(reported).toEqual([]);
  });
});
