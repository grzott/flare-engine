import { slide } from '@flare-engine/ui-fx/core';
import { FlareDiv, FlareProvider } from '@flare-engine/ui-fx/dom';
import Link from 'next/link';
import { type ReactNode, Suspense } from 'react';
import { Content, Toasts } from '../../shared/cases';

// A Server Component: it uses ui-fx with no 'use client' file of the app's own, and sends a preset
// to the browser as a prop.

export const dynamic = 'force-dynamic';

const enter = slide({ from: 'bottom', distance: 80, duration: 0.6 });

const SHELL = 'Rendered by a Server Component';
const STREAMED = 'Streamed after the shell';
const SECOND = 'Second page';

async function Streamed(): Promise<ReactNode> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return (
    <FlareDiv data-server="streamed" enter={enter}>
      {STREAMED}
    </FlareDiv>
  );
}

export default function Page(): ReactNode {
  return (
    <main>
      <FlareProvider>
        <FlareDiv data-server="shell" enter={enter}>
          {SHELL}
        </FlareDiv>
        <Suspense fallback={<hr />}>
          <Streamed />
        </Suspense>
      </FlareProvider>
      <Content name="Main" />
      <Toasts name="Toasts" />
      <Link href="/second" data-testid="navigate">
        {SECOND}
      </Link>
    </main>
  );
}
