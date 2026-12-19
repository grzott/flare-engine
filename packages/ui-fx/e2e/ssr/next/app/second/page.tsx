import { slide } from '@flare-engine/ui-fx/core';
import { FlareDiv, FlareProvider } from '@flare-engine/ui-fx/dom';
import type { ReactNode } from 'react';

const enter = slide({ from: 'bottom', distance: 80, duration: 0.6 });

const NAVIGATED = 'Mounted by a client navigation';

export default function Second(): ReactNode {
  return (
    <FlareProvider>
      <FlareDiv data-client="navigated" enter={enter}>
        {NAVIGATED}
      </FlareDiv>
    </FlareProvider>
  );
}
