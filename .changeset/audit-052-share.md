---
'@flare-engine/share': patch
---

`createNativeShareTransport` now works with the `Share` of react-native-web. That module resolves with nothing once the content is shared, where React Native resolves with an action, and the transport read the action off the missing result: `share()` rejected with a `TypeError` after the share sheet had done its work. A missing result is now reported as `{ dispatched: true, via: 'native' }`.

Its `canShare` now declines a payload that has no `message`, no `url` and no `screenshot`. It accepted every payload, and the `Share` of React Native and of react-native-web throws when it gets neither a message nor a URL, so a payload with only a `title` rejected out of `ShareManager.share()`. Such a payload now goes to the next registered transport, or ends as `{ dispatched: false, via: 'noop' }`. One thing to know if you pass a `Share`-shaped module of your own that accepted a title alone: the manager no longer hands it one.

`createWebClipboardTransport` no longer declines a payload whose `url` is an empty string and whose `message` has text. Its `canShare` was false for `{ url: '', message: 'hi' }`, although its `share()` copies the message.

The README registered the React Native transport before the two web transports, which left them unreachable. It now registers the web transports first: off the web both decline, and the payload reaches the React Native one.

<!-- symbols-ok: Share -->
