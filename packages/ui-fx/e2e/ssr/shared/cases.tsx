'use client';

import { fade, press, slide } from '@flare-engine/ui-fx/core';
import {
  FlareButton,
  FlareDiv,
  FlareList,
  FlareModal,
  FlareProvider,
  FlareToaster,
  toast,
} from '@flare-engine/ui-fx/dom';
import { type ReactNode, useEffect, useState } from 'react';

// `page.mjs` finds elements by these attributes. `data-server` is on one the server renders, and
// `data-client` on one that only the browser mounts. Each root has a name of its own.

const enter = slide({ from: 'bottom', distance: 80, duration: 0.6 });
const exit = fade({ duration: 0.2 });
const pressed = press();

const ROWS = ['one', 'two'] as const;
const rowKey = (row: string): string => row;

const CARD = 'A card the server rendered';
const LEAVE = 'Leaves when pressed';
const ADD = 'Add a card';
const LATE = 'A card the browser added';
const ONLY = 'A card only the browser renders';
const MODAL = 'A modal open from the first render';
const BEHIND = 'A checkbox on the page behind the modal';
const TOAST = 'A toast sent before the toaster hydrated';

/** Marks the document once the React root it is in has hydrated or mounted. */
function Ready({ name }: { name: string }): ReactNode {
  useEffect(() => {
    document.documentElement.dataset[`ready${name}`] = '';
  }, [name]);
  return null;
}

export function Content({ name }: { name: string }): ReactNode {
  const [late, setLate] = useState(false);
  return (
    <FlareProvider>
      <FlareDiv data-server={`${name}-card`} enter={enter}>
        {CARD}
      </FlareDiv>
      <FlareButton
        data-server={`${name}-button`}
        data-testid={`${name}-leave`}
        type="button"
        enter={enter}
        press={pressed}
        exit={exit}
        exitOn="press"
      >
        {LEAVE}
      </FlareButton>
      <FlareList
        items={ROWS}
        keyOf={rowKey}
        enter={enter}
        exit={exit}
        stagger={0.1}
        animateInitial
        render={(row) => <span data-server-row={`${name}-${row}`}>{row}</span>}
      />
      <button type="button" data-testid={`${name}-add`} onClick={() => setLate(true)}>
        {ADD}
      </button>
      {late ? (
        <FlareDiv data-client={`${name}-late`} enter={enter}>
          {LATE}
        </FlareDiv>
      ) : null}
      <Ready name={name} />
    </FlareProvider>
  );
}

export function ClientOnly({ name }: { name: string }): ReactNode {
  return (
    <FlareProvider>
      <FlareDiv data-client={`${name}-card`} enter={enter}>
        {ONLY}
      </FlareDiv>
      <Ready name={name} />
    </FlareProvider>
  );
}

// As another island may do: the store is the page's, and this runs before any root here hydrates.
if (typeof document !== 'undefined') toast(TOAST, { id: 'early', duration: 60 });

export function Toasts({ name }: { name: string }): ReactNode {
  return (
    <FlareProvider>
      <hr />
      <FlareToaster />
      <Ready name={name} />
    </FlareProvider>
  );
}

export function OpenModal({ name }: { name: string }): ReactNode {
  const [visible, setVisible] = useState(true);
  return (
    <FlareProvider>
      {/* Behind the modal, not in it: what the served dialog must not cover before it hydrates. */}
      <input type="checkbox" data-testid={`${name}-behind`} aria-label={BEHIND} />
      <FlareModal visible={visible} onClose={() => setVisible(false)}>
        <div data-testid={`${name}-dialog`}>{MODAL}</div>
      </FlareModal>
      <Ready name={name} />
    </FlareProvider>
  );
}
