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
});
