import type { Vec2 } from '@flare-engine/math';
import { type ComponentDef, defineComponent } from './component.js';

/**
 * Built-in ECS components using @flare-engine/math types.
 */

/** 2D position component. */
export const Position: ComponentDef<Vec2> = defineComponent<Vec2>('Position', () => ({
  x: 0,
  y: 0,
}));

/** 2D velocity component. */
export const Velocity: ComponentDef<Vec2> = defineComponent<Vec2>('Velocity', () => ({
  x: 0,
  y: 0,
}));

/** Rotation in radians. */
export const Rotation: ComponentDef<{ angle: number }> = defineComponent<{ angle: number }>(
  'Rotation',
  () => ({
    angle: 0,
  }),
);

/** 2D scale component. */
export const Scale: ComponentDef<Vec2> = defineComponent<Vec2>('Scale', () => ({ x: 1, y: 1 }));

/** Parent entity reference. */
export const Parent: ComponentDef<{ entity: number }> = defineComponent<{ entity: number }>(
  'Parent',
  () => ({
    entity: 0,
  }),
);

/** Countdown timer in seconds; entity expires when remaining reaches 0. */
export const Lifetime: ComponentDef<{ remaining: number }> = defineComponent<{
  remaining: number;
}>('Lifetime', () => ({
  remaining: 0,
}));

/** Pins an entity's position to a target entity plus a fixed offset. */
export const Follower: ComponentDef<{ target: number; offsetX: number; offsetY: number }> =
  defineComponent<{ target: number; offsetX: number; offsetY: number }>('Follower', () => ({
    target: 0,
    offsetX: 0,
    offsetY: 0,
  }));
