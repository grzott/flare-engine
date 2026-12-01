import {
  createFlareComponent,
  createToastStore,
  FlareButton,
  FlareFlatList,
  FlareImage,
  FlareItem,
  FlareModal,
  FlarePressable,
  FlareProvider,
  FlareText,
  FlareToaster,
  FlareTooltip,
  FlareView,
  useFlareFx,
} from '@flare-engine/ui-fx';
import type { FlarePreset } from '@flare-engine/ui-fx/core';
import { FlareFxHost } from '@flare-engine/ui-fx/fx';
import wasmUrl from 'canvaskit-wasm/bin/full/canvaskit.wasm?url';
import { type ReactNode, type Ref, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StyleSheet, Text, View, type ViewProps } from 'react-native';
import { createHarness, type GroupSpec, type Stage } from '../shared/harness';

const harness = createHarness('rnw');

const GROUPS: readonly GroupSpec[] = [
  {
    id: 'page',
    hosts: 1,
    cells: [
      { component: 'FlareView', evidence: 'onFx' },
      { component: 'FlareText', evidence: 'onFx' },
      { component: 'FlareImage', evidence: 'onFx' },
      { component: 'FlarePressable', evidence: 'onFx' },
      { component: 'FlareButton', evidence: 'onFx' },
      { component: 'createFlareComponent', evidence: 'onFx' },
      { component: 'FlareItem', evidence: 'mount' },
      { component: 'FlareFlatList', evidence: 'lifecycle' },
      { component: 'FlareToaster', evidence: 'lifecycle' },
      { component: 'FlareTooltip', evidence: 'lifecycle' },
    ],
  },
  // On its own: a modal traps focus, and mounts a host of its own.
  { id: 'modal', hosts: 2, cells: [{ component: 'FlareModal', evidence: 'lifecycle' }] },
];

const styles = StyleSheet.create({
  fill: { flex: 1 },
  box: {
    alignSelf: 'flex-start',
    width: 160,
    padding: 12,
    margin: 8,
    borderRadius: 8,
    backgroundColor: '#2a6df4',
  },
  text: { color: '#ffffff', fontSize: 14 },
  image: { width: 96, height: 64, margin: 8 },
});

// Inline, so a capture has nothing to fetch.
const PICTURE = {
  uri: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='64'%3E%3Crect width='96' height='64' fill='%23f4a52a'/%3E%3Ccircle cx='48' cy='32' r='20' fill='%23ffffff'/%3E%3C/svg%3E",
};

// From here, because the repo's lint does not know a `FlareText` for a `Text`.
const FLARE_TEXT = 'FlareText';

const ROWS: readonly string[] = ['row'];
const NO_ROWS: readonly string[] = [];

const keyOfRow = (row: string): string => row;
const noop = (): void => {};

function Card(props: ViewProps & { ref?: Ref<View> }): ReactNode {
  return <View {...props} />;
}

const FlareCard = createFlareComponent(Card);

/**
 * A ref for the cell's Flare component, whose `play` the harness is handed. `useFlareFx` types its
 * ref for a `View`; on the web the host of every component is the same kind of DOM node.
 */
function useCell(component: string): (node: unknown) => void {
  const fx = useFlareFx();
  useEffect(() => harness.registerPlay(component, fx.play), [component, fx]);
  return useCallback(
    (node: unknown) => {
      fx.ref.current = node as View | null;
    },
    [fx],
  );
}

function Label({ children }: { children: string }): ReactNode {
  return <Text style={styles.text}>{children}</Text>;
}

interface CellProps {
  preset: FlarePreset;
}

function ViewCell({ preset }: CellProps): ReactNode {
  const ref = useCell('FlareView');
  return (
    <FlareView
      ref={ref}
      testID="FlareView"
      style={styles.box}
      enter={preset}
      onFx={harness.onFx('FlareView')}
    >
      <Label>FlareView</Label>
    </FlareView>
  );
}

function TextCell({ preset }: CellProps): ReactNode {
  const ref = useCell('FlareText');
  return (
    <FlareText
      ref={ref}
      testID="FlareText"
      style={[styles.box, styles.text]}
      enter={preset}
      onFx={harness.onFx('FlareText')}
    >
      {FLARE_TEXT}
    </FlareText>
  );
}

function ImageCell({ preset }: CellProps): ReactNode {
  const ref = useCell('FlareImage');
  return (
    <FlareImage
      ref={ref}
      testID="FlareImage"
      style={styles.image}
      source={PICTURE}
      enter={preset}
      onFx={harness.onFx('FlareImage')}
    />
  );
}

function PressableCell({ preset }: CellProps): ReactNode {
  const ref = useCell('FlarePressable');
  return (
    <FlarePressable
      ref={ref}
      testID="FlarePressable"
      style={styles.box}
      enter={preset}
      onFx={harness.onFx('FlarePressable')}
    >
      <Label>FlarePressable</Label>
    </FlarePressable>
  );
}

function ButtonCell({ preset }: CellProps): ReactNode {
  const ref = useCell('FlareButton');
  return (
    <FlareButton
      ref={ref}
      testID="FlareButton"
      style={styles.box}
      label="FlareButton"
      enter={preset}
      onFx={harness.onFx('FlareButton')}
    />
  );
}

function CardCell({ preset }: CellProps): ReactNode {
  const ref = useCell('createFlareComponent');
  return (
    <FlareCard
      ref={ref}
      testID="createFlareComponent"
      style={styles.box}
      enter={preset}
      onFx={harness.onFx('createFlareComponent')}
    >
      <Label>createFlareComponent</Label>
    </FlareCard>
  );
}

function ItemCell({ preset }: CellProps): ReactNode {
  return (
    <FlareItem itemKey="item" enter={preset}>
      <View testID="FlareItem" style={styles.box}>
        <Label>FlareItem</Label>
      </View>
    </FlareItem>
  );
}

interface StepProps extends CellProps {
  step: Stage['step'];
}

function FlatListCell({ preset, step }: StepProps): ReactNode {
  return (
    <FlareFlatList
      data={step === 'enter' ? ROWS : NO_ROWS}
      keyExtractor={keyOfRow}
      renderItem={({ item }) => (
        <View testID="FlareFlatList" style={styles.box}>
          <Label>{item}</Label>
        </View>
      )}
      enter={preset}
      exit={preset}
      animateInitial
    />
  );
}

function ToasterCell({ preset, step }: StepProps): ReactNode {
  const [store] = useState(createToastStore);
  useEffect(() => {
    if (step === 'exit') {
      store.dismiss('toast');
      return;
    }
    store.show(
      <View testID="FlareToaster" style={styles.box}>
        <Label>toast</Label>
      </View>,
      { id: 'toast', duration: Number.POSITIVE_INFINITY },
    );
  }, [store, step]);
  return <FlareToaster store={store} enter={preset} exit={preset} />;
}

function TooltipCell({ preset, step }: StepProps): ReactNode {
  // A press toggles the bubble: one opens it for the enter, the next closes it for the exit. On
  // react-native-web the tooltip reads a press from the pointer coming up on its anchor.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each step is one press
  useEffect(() => {
    document
      .querySelector('[data-testid="tooltip-anchor"]')
      ?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  }, [step]);
  return (
    <FlareTooltip
      trigger="press"
      content={
        <View testID="FlareTooltip" style={styles.box}>
          <Label>tip</Label>
        </View>
      }
      enter={preset}
      exit={preset}
    >
      <View testID="tooltip-anchor" style={styles.box}>
        <Label>anchor</Label>
      </View>
    </FlareTooltip>
  );
}

function StageView({ stage }: { stage: Stage }): ReactNode {
  const { preset } = stage.preset;
  if (stage.group === 'modal') {
    return (
      <FlareModal visible={stage.step === 'enter'} onClose={noop} enter={preset} exit={preset}>
        <View testID="FlareModal" style={styles.box}>
          <Label>modal</Label>
        </View>
      </FlareModal>
    );
  }
  return (
    <>
      <ViewCell preset={preset} />
      <TextCell preset={preset} />
      <ImageCell preset={preset} />
      <PressableCell preset={preset} />
      <ButtonCell preset={preset} />
      <CardCell preset={preset} />
      <ItemCell preset={preset} />
      <FlatListCell preset={preset} step={stage.step} />
      <ToasterCell preset={preset} step={stage.step} />
      <TooltipCell preset={preset} step={stage.step} />
    </>
  );
}

function App(): ReactNode {
  const stage = harness.useStage();
  return (
    <View style={styles.fill}>
      <FlareProvider>
        <FlareFxHost wasmUrl={wasmUrl}>
          {stage !== null && <StageView key={`${stage.group}:${stage.preset.id}`} stage={stage} />}
        </FlareFxHost>
      </FlareProvider>
    </View>
  );
}

const root = document.getElementById('root');
if (root === null) throw new Error('ui-fx e2e: the page has no #root');
createRoot(root).render(<App />);
harness.run(GROUPS);
