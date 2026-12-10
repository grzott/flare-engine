import { resolve } from 'node:path';
import { describeTreeShake } from '../../../scripts/test-support/tree-shake.js';

describeTreeShake({
  packageDir: resolve(import.meta.dir, '..'),
  reactFreeExport: 'createMemoryAchievements',
  contextExport: 'AchievementsContext',
});
