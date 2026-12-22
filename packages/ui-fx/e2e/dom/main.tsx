import type { FlarePreset } from '@flare-engine/ui-fx/core';
import {
  createFlareComponent,
  createToastStore,
  FlareButton,
  FlareDiv,
  FlareImg,
  FlareLi,
  FlareList,
  FlareModal,
  FlareProvider,
  FlareSpan,
  FlareToaster,
  FlareTooltip,
  useFlareFx,
} from '@flare-engine/ui-fx/dom';
import { FlareFxHost } from '@flare-engine/ui-fx/fx';
import wasmUrl from 'canvaskit-wasm/bin/full/canvaskit.wasm?url';
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createRoot } from 'react-dom/client';
import { createHarness, type GroupSpec, type Stage } from '../shared/harness';

const harness = createHarness('dom');

const GROUPS: readonly GroupSpec[] = [
  {
    id: 'page',
    hosts: 1,
    cells: [
      { component: 'FlareDiv', evidence: 'onFx' },
      { component: 'FlareSpan', evidence: 'onFx' },
      { component: 'FlareImg', evidence: 'onFx' },
      { component: 'FlareLi', evidence: 'onFx' },
      { component: 'FlareButton', evidence: 'onFx' },
      { component: 'createFlareComponent', evidence: 'onFx' },
      { component: 'FlareList', evidence: 'lifecycle' },
      { component: 'FlareToaster', evidence: 'lifecycle' },
      { component: 'FlareTooltip', evidence: 'lifecycle' },
    ],
  },
  // On its own: a modal dialog makes the rest of the page inert, and mounts a host of its own.
  { id: 'modal', hosts: 2, cells: [{ component: 'FlareModal', evidence: 'lifecycle' }] },
];

const BOX: CSSProperties = {
  display: 'inline-block',
  width: 140,
  padding: 12,
  margin: 8,
  borderRadius: 8,
  background: '#2a6df4',
  color: '#ffffff',
  font: '14px sans-serif',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
};

const IMAGE: CSSProperties = { width: 96, height: 64, margin: 8 };

// Inline, so a capture has nothing to fetch.
const PICTURE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='64'%3E%3Crect width='96' height='64' fill='%23f4a52a'/%3E%3Ccircle cx='48' cy='32' r='20' fill='%23ffffff'/%3E%3C/svg%3E";

// What the cells show. From here, because the repo's lint takes text written inside JSX anywhere
// under `packages/` for React Native text outside a `Text`.
const TEXT = {
  div: 'FlareDiv',
  span: 'FlareSpan',
  li: 'FlareLi',
  button: 'FlareButton',
  card: 'createFlareComponent',
  toast: 'toast',
  tip: 'tip',
  anchor: 'anchor',
  modal: 'modal',
  open: 'Open the modal',
  // The name `run.mjs` looks the dialog up by.
  modalName: 'Delete the file?',
  confirm: 'Delete',
} as const;

const ROWS: readonly string[] = ['row'];
const NO_ROWS: readonly string[] = [];

const keyOfRow = (row: string): string => row;
const noop = (): void => {};

function Card(props: ComponentProps<'section'>): ReactNode {
  return <section {...props} />;
}

const FlareCard = createFlareComponent(Card);

/** A ref for the cell's Flare component, whose `play` the harness is handed. */
function useCell<E extends HTMLElement>(component: string): RefObject<E | null> {
  const fx = useFlareFx<E>();
  useEffect(() => harness.registerPlay(component, fx.play), [component, fx]);
  return fx.ref;
}

interface CellProps {
  preset: FlarePreset;
}

function DivCell({ preset }: CellProps): ReactNode {
  const ref = useCell<HTMLDivElement>('FlareDiv');
  return (
    <FlareDiv
      ref={ref}
      data-testid="FlareDiv"
      style={BOX}
      enter={preset}
      onFx={harness.onFx('FlareDiv')}
    >
      {TEXT.div}
    </FlareDiv>
  );
}

function SpanCell({ preset }: CellProps): ReactNode {
  const ref = useCell<HTMLSpanElement>('FlareSpan');
  return (
    <FlareSpan
      ref={ref}
      data-testid="FlareSpan"
      style={BOX}
      enter={preset}
      onFx={harness.onFx('FlareSpan')}
    >
      {TEXT.span}
    </FlareSpan>
  );
}

function ImgCell({ preset }: CellProps): ReactNode {
  const ref = useCell<HTMLImageElement>('FlareImg');
  return (
    <FlareImg
      ref={ref}
      data-testid="FlareImg"
      style={IMAGE}
      src={PICTURE}
      alt="FlareImg"
      enter={preset}
      onFx={harness.onFx('FlareImg')}
    />
  );
}

function LiCell({ preset }: CellProps): ReactNode {
  const ref = useCell<HTMLLIElement>('FlareLi');
  return (
    <ul>
      <FlareLi
        ref={ref}
        data-testid="FlareLi"
        style={BOX}
        enter={preset}
        onFx={harness.onFx('FlareLi')}
      >
        {TEXT.li}
      </FlareLi>
    </ul>
  );
}

function ButtonCell({ preset }: CellProps): ReactNode {
  const ref = useCell<HTMLButtonElement>('FlareButton');
  return (
    <FlareButton
      ref={ref}
      type="button"
      data-testid="FlareButton"
      style={BOX}
      enter={preset}
      onFx={harness.onFx('FlareButton')}
    >
      {TEXT.button}
    </FlareButton>
  );
}

function CardCell({ preset }: CellProps): ReactNode {
  const ref = useCell<HTMLElement>('createFlareComponent');
  return (
    <FlareCard
      ref={ref}
      data-testid="createFlareComponent"
      style={BOX}
      enter={preset}
      onFx={harness.onFx('createFlareComponent')}
    >
      {TEXT.card}
    </FlareCard>
  );
}

interface StepProps extends CellProps {
  step: Stage['step'];
}

function ListCell({ preset, step }: StepProps): ReactNode {
  return (
    <FlareList
      items={step === 'enter' ? ROWS : NO_ROWS}
      keyOf={keyOfRow}
      render={(row) => (
        <span data-testid="FlareList" style={BOX}>
          {row}
        </span>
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
      <span data-testid="FlareToaster" style={BOX}>
        {TEXT.toast}
      </span>,
      { id: 'toast', duration: Number.POSITIVE_INFINITY },
    );
  }, [store, step]);
  return <FlareToaster store={store} enter={preset} exit={preset} />;
}

function TooltipCell({ preset, step }: StepProps): ReactNode {
  const anchor = useRef<HTMLButtonElement>(null);
  // A press toggles the bubble: one opens it for the enter, the next closes it for the exit.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each step is one press
  useEffect(() => {
    anchor.current?.click();
  }, [step]);
  return (
    <FlareTooltip
      trigger="press"
      content={
        <span data-testid="FlareTooltip" style={BOX}>
          {TEXT.tip}
        </span>
      }
      enter={preset}
      exit={preset}
    >
      <button ref={anchor} type="button">
        {TEXT.anchor}
      </button>
    </FlareTooltip>
  );
}

function StageView({ stage }: { stage: Stage }): ReactNode {
  const { preset } = stage.preset;
  if (stage.group === 'modal') {
    return (
      <FlareModal visible={stage.step === 'enter'} onClose={noop} enter={preset} exit={preset}>
        <div data-testid="FlareModal" style={BOX}>
          {TEXT.modal}
        </div>
      </FlareModal>
    );
  }
  return (
    <>
      <DivCell preset={preset} />
      <SpanCell preset={preset} />
      <ImgCell preset={preset} />
      <LiCell preset={preset} />
      <ButtonCell preset={preset} />
      <CardCell preset={preset} />
      <ListCell preset={preset} step={stage.step} />
      <ToasterCell preset={preset} step={stage.step} />
      <TooltipCell preset={preset} step={stage.step} />
    </>
  );
}

function App(): ReactNode {
  const stage = harness.useStage();
  return (
    <FlareProvider>
      <FlareFxHost wasmUrl={wasmUrl}>
        {stage !== null && <StageView key={`${stage.group}:${stage.preset.id}`} stage={stage} />}
      </FlareFxHost>
    </FlareProvider>
  );
}

const CARD: CSSProperties = { ...BOX, display: 'block', width: 240, padding: 32, margin: 0 };

/**
 * The page of `?case=modal`: a button that opens a named modal a click on the backdrop closes.
 * `run.mjs` drives it with a real mouse, so it plays no preset by itself and leaves no report.
 */
function ModalCase(): ReactNode {
  const [visible, setVisible] = useState(false);
  return (
    <FlareProvider>
      <button type="button" data-testid="opener" onClick={() => setVisible(true)}>
        {TEXT.open}
      </button>
      <FlareModal
        visible={visible}
        onClose={() => setVisible(false)}
        aria-label={TEXT.modalName}
        className="modal-card"
        dismissOnBackdrop
      >
        <div data-testid="modal-content" style={CARD}>
          <button type="button">{TEXT.confirm}</button>
        </div>
      </FlareModal>
    </FlareProvider>
  );
}

const modalCase = new URLSearchParams(location.search).get('case') === 'modal';

const root = document.getElementById('root');
if (root === null) throw new Error('ui-fx e2e: the page has no #root');
createRoot(root).render(modalCase ? <ModalCase /> : <App />);
if (!modalCase) harness.run(GROUPS);
