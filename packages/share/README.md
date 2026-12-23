# @flare-engine/share

Cross-platform screenshot capture (Skia `makeImageSnapshot`) + share-sheet orchestration with pluggable transports. `captureScreenshotAsync(source, opts?)` resolves to `{ bytes, base64, format, width, height }`; the image's encoders may return a value (react-native-skia up to 3.8.1) or a promise (from 3.9.0). The synchronous `captureScreenshot` is deprecated. `ShareManager` cascades through registered transports — first one whose `canShare(payload)` returns true wins. Built-in transports cover Web Share API, Web Clipboard fallback, native RN `Share`, and `expo-sharing` (image files, for Android screenshots). `createScreenshotScene` wires a one-shot capture scene for store-asset workflows.

## Install

```sh
bun add @flare-engine/share
```

## Usage

```ts
import { Share } from 'react-native';
import { captureScreenshotAsync, ShareManager, createNativeShareTransport,
         createWebShareTransport, createWebClipboardTransport } from '@flare-engine/share';
import type { CaptureSource } from '@flare-engine/share';

declare const source: CaptureSource;

const shot = await captureScreenshotAsync(source, { format: 'png' });

const share = new ShareManager()
  .register(createWebShareTransport(navigator, File))
  .register(createWebClipboardTransport(navigator))
  .register(createNativeShareTransport(Share));

if (shot) {
  await share.share({ message: 'New high score! https://example.com', screenshot: shot });
}
```

Register the web transports before the RN one. In a browser they take the payload. On iOS and
Android there is no `navigator.share` and no `navigator.clipboard`, so both decline and the payload
reaches RN `Share`. The RN transport accepts every payload that has a `message`, a `url` or a
`screenshot`, so a transport registered after it is chosen only for a payload with none of them.

Platform notes:

- `createWebShareTransport` attaches the screenshot as a `File` when the browser's
  `navigator.canShare({ files })` accepts it.
- `createNativeShareTransport` attaches it on iOS as a `data:image/<format>;base64,…` URL, only
  when `url` is unset — an explicit `url` wins and no image is attached then. Android's RN `Share`
  forwards only `title` and `message`, so put a link in `message`; the image is not attached there,
  and a payload with a screenshot but no `message` opens an empty sheet that still reports
  `dispatched: true`. It declines a payload with only a `title`, which RN `Share` throws on. On
  react-native-web, RN `Share` calls `navigator.share`: the result is `dispatched: true` once
  shared, and a cancelled share or a browser without `navigator.share` rejects.
- `createWebClipboardTransport` copies `message` and `url` text only.
- `createExpoShareTransport` shares the screenshot as an image file; see below.

## Android screenshots

RN's `Share` cannot attach an image on Android. `createExpoShareTransport(sharing, files)` writes
the screenshot to a file and hands its URI to `expo-sharing`. Register it **before** the RN
transport: its `canShare` is true only when the payload has a `screenshot`, so screenshot payloads
reach `expo-sharing` and text-only payloads fall through to RN `Share`.

```ts no-check
import { Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { createExpoShareTransport, createNativeShareTransport, ShareManager } from '@flare-engine/share';
import type { ShareFileWriterLike } from '@flare-engine/share';

const files: ShareFileWriterLike = {
  async writeBase64File(name, base64) {
    const f = new File(Paths.cache, name);
    await f.write(base64, { encoding: 'base64' });
    return f.uri;
  },
};

const share = new ShareManager()
  .register(createExpoShareTransport(Sharing, files))
  .register(createNativeShareTransport(Share));
```

`files` is one callback that writes base64 data to a file and resolves to its URI. The adapter
above uses the `File` API of `expo-file-system` 58, where `write` creates the file or overwrites
it. With the `expo-file-system/legacy` entry, write it this way instead:

```ts no-check
import { cacheDirectory, writeAsStringAsync } from 'expo-file-system/legacy';
import type { ShareFileWriterLike } from '@flare-engine/share';

const files: ShareFileWriterLike = {
  async writeBase64File(name, base64) {
    const uri = `${cacheDirectory}${name}`;
    await writeAsStringAsync(uri, base64, { encoding: 'base64' });
    return uri;
  },
};
```

Limits:

- `expo-sharing` shares one file and no text. The screenshot goes out alone: `message` and `url`
  are dropped, and `title` becomes the chooser's `dialogTitle`.
- The file is always named `screenshot.<format>`, so each share overwrites the previous one.
- The result is `{ dispatched: true, via: 'native' }` once the sheet has opened; `expo-sharing`
  does not say whether the user finished the share. When `isAvailableAsync()` resolves false,
  nothing is written and the result is `{ dispatched: false, via: 'native' }`. A failed write or a
  rejected `shareAsync` rejects the `share()` promise.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineshare).

## License

Apache-2.0
