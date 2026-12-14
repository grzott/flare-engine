/**
 * Type-level probe, not a bun test: a ref to the mounted view, `ComponentRef<typeof View>`, must
 * pass to `Button`, `Panel` and `Label` with no cast. Under React Native's generated types `View`
 * and `Text` are function components, so a prop typed `Ref<View>` refuses it (#880).
 *
 * Checked twice: by the root `bun run typecheck:tests` under the default types, and by this
 * package's `typecheck` under the generated ones (`tsconfig.rn-strict.json`).
 */
import { type ComponentRef, type ReactNode, useRef } from 'react';
import type { Text, View } from 'react-native';
import { Button } from '../src/button.js';
import { Label } from '../src/label.js';
import { Panel } from '../src/panel.js';

export function RefsToMountedViews(): ReactNode {
  const button = useRef<ComponentRef<typeof View>>(null);
  const panel = useRef<ComponentRef<typeof View>>(null);
  const label = useRef<ComponentRef<typeof Text>>(null);
  return (
    <Panel ref={panel}>
      <Button label="Go" ref={button} />
      <Label ref={label}>hello</Label>
    </Panel>
  );
}
