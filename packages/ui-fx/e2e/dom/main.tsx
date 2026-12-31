import { dust, type FlarePreset, fade, press } from '@flare-engine/ui-fx/core';
import {
  createFlareComponent,
  createToastStore,
  FlareButton,
  FlareDiv,
  FlareImg,
  FlareLi,
  FlareList,
  FlareModal,
  FlarePresence,
  FlareProvider,
  FlareSpan,
  FlareToaster,
  FlareTooltip,
  useFlareFx,
} from '@flare-engine/ui-fx/dom';
import { FlareFxHost, modernScreenshotRasterizer, setWebRasterizer } from '@flare-engine/ui-fx/fx';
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
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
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

// From the page's own origin, in `public/`: the policy of `./dom` takes no `data:` image.
const PICTURE = '/picture.svg';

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
  remove: 'Remove the button',
  // What `run.mjs` reads in the live regions.
  saved: 'Saved',
  failed: 'Not saved',
  timed: 'Sent',
  kept: 'Deleted',
  undo: 'Undo',
  showSaved: 'Show a toast',
  showFailed: 'Show an assertive toast',
  showTimed: 'Show a toast that leaves',
  showKept: 'Show a toast with a button',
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

/**
 * The page of `?case=served`: what a server sends anything of ui-fx's own for. A closed tooltip is
 * its anchor, and a modal visible from the first render an empty dialog.
 */
function ServedCase(): ReactNode {
  return (
    <FlareProvider>
      <FlareTooltip content={TEXT.tip}>
        <button type="button" data-served-anchor="">
          {TEXT.anchor}
        </button>
      </FlareTooltip>
      <FlareModal visible onClose={noop} aria-label={TEXT.modalName}>
        {TEXT.modal}
      </FlareModal>
    </FlareProvider>
  );
}

/**
 * Puts the markup a server sends for `ServedCase` in the page, so the browser parses it under the
 * page's policy, and hydrates it. `run.mjs` reads the markup and what hydration had to repair.
 */
function hydrateServed(container: HTMLElement): void {
  const html = renderToString(<ServedCase />);
  const repaired: string[] = [];
  container.innerHTML = html;
  hydrateRoot(container, <ServedCase />, {
    onRecoverableError: (error) => repaired.push(String(error)),
  });
  Reflect.set(window, '__FLARE_SERVED__', { html, repaired });
}

// Short, and away from every edge of the viewport: a child that takes it for its containing block
// is nowhere near the bottom of the viewport.
const WRAPPER: CSSProperties = { ...BOX, display: 'block', height: 120, margin: 40 };

const PINNED: CSSProperties = {
  position: 'fixed',
  left: 0,
  bottom: 0,
  width: 120,
  height: 24,
  background: '#f4a52a',
};

const REST_ENTER = fade({ duration: 0.2 });
const REST_PRESS = press({ duration: 0.1 });

/**
 * The page of `?case=rest`: a `FlareDiv` that enters and takes a press, around a child that is
 * `position: fixed` to the bottom of the viewport. `run.mjs` reads both once the enter has ended,
 * and again after a press with a real mouse.
 */
function RestCase(): ReactNode {
  return (
    <FlareProvider>
      <FlareDiv
        data-testid="rest-wrapper"
        style={WRAPPER}
        enter={REST_ENTER}
        press={REST_PRESS}
        onEntered={() => Reflect.set(window, '__FLARE_REST__', true)}
      >
        <div data-testid="rest-pinned" style={PINNED} />
      </FlareDiv>
    </FlareProvider>
  );
}

// As a page header is: positioned, with a `z-index` of its own, and painted over what is under it.
// Of a set height: the button is unmounted while its exit is still drawn, and where it stood has
// to stay inside the header.
const HEADER: CSSProperties = {
  position: 'relative',
  zIndex: 5,
  height: 120,
  padding: 48,
  background: '#f4a52a',
};

// Long enough for `run.mjs` to take several pictures of it.
const STACK_EXIT = dust({ duration: 3 });

// `?z=` is the `zIndex` the host is given. Without it the host has its own.
const stackZ = new URLSearchParams(location.search).get('z');
const STACK_Z_INDEX = stackZ === null ? undefined : Number(stackZ);

/**
 * The page of `?case=stack`: a `FlareButton` with a `dust` exit inside a header that has a
 * `z-index`, and outside it a button that takes the first away. `run.mjs` takes pictures of where
 * the `FlareButton` stood while its exit is drawn.
 */
function StackCase(): ReactNode {
  const [shown, setShown] = useState(true);
  return (
    <FlareProvider>
      <FlareFxHost wasmUrl={wasmUrl} zIndex={STACK_Z_INDEX}>
        <header data-testid="stack-header" style={HEADER}>
          <FlarePresence>
            {shown ? (
              <FlareButton
                key="button"
                type="button"
                data-testid="stack-button"
                style={BOX}
                exit={STACK_EXIT}
              >
                {TEXT.button}
              </FlareButton>
            ) : null}
          </FlarePresence>
        </header>
        <button type="button" data-testid="stack-remove" onClick={() => setShown(false)}>
          {TEXT.remove}
        </button>
      </FlareFxHost>
    </FlareProvider>
  );
}

const CARDS: readonly string[] = ['one', 'two', 'three', 'four', 'five', 'six'];

/**
 * The page of `?case=grid`: a `FlareList` of six cards whose container has the class of
 * `public/grid.css`, a grid of three columns, and an `aria-label`. Nothing here styles the
 * container. `run.mjs` reads where the rows are.
 */
function GridCase(): ReactNode {
  return (
    <FlareProvider>
      <FlareList
        items={CARDS}
        keyOf={keyOfRow}
        render={(card) => <span style={BOX}>{card}</span>}
        className="card-grid"
        // The name `run.mjs` looks the list up by.
        aria-label="Projects"
        data-testid="grid"
        rowProps={(card) => ({ 'data-testid': 'grid-row', 'data-card': card })}
      />
    </FlareProvider>
  );
}

// Long enough for `run.mjs` to move focus into a toast before it leaves, and no longer.
const TOAST_SECONDS = 2;

/**
 * The page of `?case=toast`: a `FlareToaster` with no toast, and four buttons that each show one.
 * Two stay, one of them assertive. Two leave after `TOAST_SECONDS`, one of them with a button
 * inside. `run.mjs` reads the live regions before and after, and moves focus to that button.
 */
function ToastCase(): ReactNode {
  const [store] = useState(createToastStore);
  const forever = Number.POSITIVE_INFINITY;
  return (
    <FlareProvider>
      <button
        type="button"
        data-testid="show-saved"
        onClick={() => store.show(TEXT.saved, { id: 'saved', duration: forever })}
      >
        {TEXT.showSaved}
      </button>
      <button
        type="button"
        data-testid="show-failed"
        onClick={() =>
          store.show(TEXT.failed, { id: 'failed', duration: forever, assertive: true })
        }
      >
        {TEXT.showFailed}
      </button>
      <button
        type="button"
        data-testid="show-timed"
        onClick={() =>
          store.show(<span data-testid="toast-timed">{TEXT.timed}</span>, {
            id: 'timed',
            duration: TOAST_SECONDS,
          })
        }
      >
        {TEXT.showTimed}
      </button>
      <button
        type="button"
        data-testid="show-kept"
        onClick={() =>
          store.show(
            <span data-testid="toast-kept">
              {TEXT.kept}
              <button type="button" data-testid="toast-undo">
                {TEXT.undo}
              </button>
            </span>,
            { id: 'kept', duration: TOAST_SECONDS },
          )
        }
      >
        {TEXT.showKept}
      </button>
      {/* All four at once: a toast that waits behind three others has no countdown yet. */}
      <FlareToaster store={store} visibleToasts={4} />
    </FlareProvider>
  );
}

// Several viewports tall, so the page scrolls, and as wide as the page lets it be.
const TALL: CSSProperties = { height: 4000, background: 'linear-gradient(#ffffff, #2a6df4)' };

// Fixed, so that focusing it scrolls nothing.
const LOCK_OPENER: CSSProperties = { position: 'fixed', top: 0, left: 0 };

// Fixed to the right edge of the viewport, which is where a scrollbar that goes moves things.
const CORNER: CSSProperties = {
  position: 'fixed',
  top: 0,
  right: 0,
  width: 40,
  height: 24,
  background: '#f4a52a',
};

/**
 * The page of `?case=lock`: a page several viewports tall, and a button that opens a modal with
 * `lockScroll`. `run.mjs` scrolls it, opens the modal from the keyboard, and reads where the page
 * and the two boxes are while a real wheel and the keyboard try to scroll it, and after Escape.
 */
function LockCase(): ReactNode {
  const [visible, setVisible] = useState(false);
  return (
    <FlareProvider>
      <div data-testid="lock-page" style={TALL} />
      <div data-testid="lock-corner" style={CORNER} />
      <button
        type="button"
        data-testid="opener"
        style={LOCK_OPENER}
        onClick={() => setVisible(true)}
      >
        {TEXT.open}
      </button>
      <FlareModal
        visible={visible}
        onClose={() => setVisible(false)}
        aria-label={TEXT.modalName}
        className="modal-card"
        lockScroll
      >
        <div data-testid="modal-content" style={CARD}>
          <button type="button">{TEXT.confirm}</button>
        </div>
      </FlareModal>
    </FlareProvider>
  );
}

const CASES: Record<string, () => ReactNode> = {
  grid: GridCase,
  lock: LockCase,
  modal: ModalCase,
  rest: RestCase,
  stack: StackCase,
  toast: ToastCase,
};

const pageCase = new URLSearchParams(location.search).get('case');
const Page = (pageCase !== null && CASES[pageCase]) || App;

const root = document.getElementById('root');
if (root === null) throw new Error('ui-fx e2e: the page has no #root');
if (pageCase === 'stack') setWebRasterizer(await modernScreenshotRasterizer());
if (pageCase === 'served') hydrateServed(root);
else createRoot(root).render(<Page />);
if (pageCase === null) harness.run(GROUPS);
