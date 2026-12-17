/**
 * Type-level probe, not a bun test: the same refs as `fx-ref-assignability.tsx`, read from the
 * built declarations and not from `src`. An export with no annotation is written into
 * `dist/*.d.mts` with its type spelled out from the React Native installed at build time, where
 * `View` is a class, so `RefAttributes<View>` there names the component once an app reads it under
 * the generated types (#939). `src` keeps `typeof Pressable` and cannot show that.
 *
 * It imports this package by name, so it needs `dist`. Checked twice: by this package's `test`
 * under the generated types (`tsconfig.rn-strict-dist.json`), and by the root
 * `bun run typecheck:tests` under the default ones. Both run after the build.
 */
import { FlareButton, FlarePressable, FlareView, useFlareFx } from '@flare-engine/ui-fx';
import { type ComponentRef, type ReactNode, useRef } from 'react';
import type { Pressable } from 'react-native';

export function DocumentedUse(): ReactNode {
  const view = useFlareFx();
  const pressable = useFlareFx();
  const button = useFlareFx();
  return (
    <FlareView ref={view.ref}>
      <FlarePressable ref={pressable.ref} />
      <FlareButton ref={button.ref} />
    </FlareView>
  );
}

export function OwnRef(): ReactNode {
  const ref = useRef<ComponentRef<typeof Pressable>>(null);
  return <FlarePressable ref={ref} />;
}
