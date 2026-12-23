---
'@flare-engine/deep-links': patch
---

`DeepLinkManager.start()` no longer handles the initial URL when it should not. It reads that URL asynchronously, over a few milliseconds with `createNativeSource`, and handled whatever the read returned:

- After a `stop()` during the read, `onMatch` still fired and `current` was set on a stopped manager. The URL is now dropped.
- After `start()`, `stop()`, `start()` during the read, which is what React's StrictMode does to an effect in development, the launch link was handled twice with `createNativeSource` and `createWebSource`. The second `start()` now waits for the read already in flight, and the URL is handled once.
- A link that arrived from the source during the read was followed by the older initial URL, which then became `current`. The initial URL is now dropped when the source delivered a link that matched a route during its read. A link the router does not match leaves it to be handled, and so does a URL you pass to `handle()` yourself during the read: only links from the source count.

A manager stopped and started again after the read has settled reads the initial URL again, as before. A rejected read still rejects `start()` and leaves the subscription in place.

`parseUrl` keeps a `+` in a path segment. It turned every `+` into a space, in the path as well as in the query, so `/lang/c++` gave the segment `c  ` and a route `/lang/:name` got that as its `name`. In a query key or value a `+` is still a space, and `%2B` decodes to `+` in both places.

The `push()` of `createMemorySource` now calls only the handlers subscribed when the push began, as `createWebSource` does. A handler subscribed during a push also received that push, so an `onMatch` listener that stopped and restarted its manager was called again for the same URL, once more for every restart.

A `DeepLinkManager` now ignores a URL its source delivers after `stop()`. A source that calls the handlers subscribed when a dispatch began also calls one that was removed during it, so a manager stopped by an earlier handler of the same dispatch, such as the `onMatch` listener of a second manager on the same source, still fired `onMatch` and set `current`. That happened with `createWebSource`, and would have with `createMemorySource` after the change above.
