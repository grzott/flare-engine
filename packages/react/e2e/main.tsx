import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import wasmUrl from 'canvaskit-wasm/bin/full/canvaskit.wasm?url';
import { createRoot } from 'react-dom/client';

/** What `run.mjs` reads and drives. */
export interface E2EPage {
  /** Every canvas a scene capture was built on, oldest first. */
  captures: OffscreenCanvas[];
  /** How many of `captures` still have their WebGL context. */
  liveCaptures(): number;
  /** Lose the WebGL context of `canvas`, and of no other. */
  lose(canvas: HTMLCanvasElement | OffscreenCanvas): void;
}

const captures: OffscreenCanvas[] = [];
globalThis.OffscreenCanvas = class extends OffscreenCanvas {
  constructor(width: number, height: number) {
    super(width, height);
    captures.push(this);
  }
};

const page: E2EPage = {
  captures,
  liveCaptures() {
    return captures.filter((canvas) => canvas.getContext('webgl2')?.isContextLost() === false)
      .length;
  },
  lose(canvas) {
    // The context CanvasKit made: a canvas answers with the one it already has.
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    const lossControl = gl?.getExtension('WEBGL_lose_context');
    if (!lossControl) throw new Error('this canvas has no WebGL 2 context to lose');
    lossControl.loseContext();
  },
};

// RN-Skia reads the CanvasKit global as it loads, so GameView is imported after it is set.
await LoadSkiaWeb({ locateFile: () => wasmUrl });
const { GameView } = await import('../src/index');

const root = document.getElementById('root');
if (root === null) throw new Error('no #root');
createRoot(root).render(<GameView config={{ clearColor: 0xffff0000 }} style={{ flex: 1 }} />);
Reflect.set(window, '__FLARE_E2E__', page);
