/**
 * Type-level probe, not a bun test: `useFlareFx().ref` must pass to a Flare component's `ref`, and
 * so must a ref to the mounted view, with no cast. Under React Native's generated types `View` is
 * a function component, so a `RefObject<View | null>` is refused there (#880).
 *
 * Checked twice: by the root `bun run typecheck:tests` under the default types, and by this
 * package's `typecheck` under the generated ones (`tsconfig.rn-strict.json`).
 */
import { type ComponentRef, type ReactNode, useRef } from 'react';
import type { View } from 'react-native';
import { useFlareFx } from '../../src/rn/use-flare-fx';
import { FlareView } from '../../src/rn/wrappers';

export function DocumentedUse(): ReactNode {
  const fx = useFlareFx();
  return <FlareView ref={fx.ref} />;
}

export function OwnRef(): ReactNode {
  const ref = useRef<ComponentRef<typeof View>>(null);
  return <FlareView ref={ref} />;
}
