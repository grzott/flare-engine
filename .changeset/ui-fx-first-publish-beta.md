---
'@flare-engine/ui-fx': patch
---

**Added:** `@flare-engine/ui-fx` is now published, as a **Beta** package (#417). It animates an app's
own React Native, react-native-web and React DOM components.

- **Live presets.** `fade`, `slide`, `press`, `flip` and `emerge` animate an element's own style on
  enter, exit and press. They also drive keyed lists, a modal, a toaster and a tooltip.
- **Snapshot effects.** `shatter`, `disintegrate`, `dust`, `iris`, shader `emerge` and a custom
  `shaderEffect` play on an overlay, drawn with React Native Skia or CanvasKit. Where one cannot
  play, the element plays a live fallback.
- **Entries.** `.` for React Native and react-native-web, `./dom` for React DOM, `./core` for the
  presets, `./fx` for the snapshot-effect host, and `./flash-list` and `./legend-list` for those lists.
- **Server rendering.** `./dom` renders on a server and hydrates, in the Next.js app router and in
  Astro islands. Content the server rendered plays no `enter` when it hydrates.
- **Peers.** Only `react` is required. The native floors are higher than in the rest of the engine:
  `react-native` 0.86, `react-native-reanimated` 4.7, `react-native-worklets` 0.13 and
  `@shopify/react-native-skia` 2.14.
- **Not verified yet.** iOS and Safari. What was run, and where, is in the package README.
