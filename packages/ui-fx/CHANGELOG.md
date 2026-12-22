# @flare-engine/ui-fx

## 0.5.1

### Patch Changes

- Updated dependencies [ef37876]
  - @flare-engine/render-web@0.5.1
  - @flare-engine/a11y@0.5.1
  - @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- 106cf1e: **Added:** `@flare-engine/ui-fx` is now published, as a **Beta** package (#417). It animates an app's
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

- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [60516c6]
  - @flare-engine/math@0.5.0
  - @flare-engine/render-web@0.5.0
  - @flare-engine/a11y@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/a11y@0.4.19
  - @flare-engine/render-web@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/a11y@0.4.18
- @flare-engine/math@0.4.18
- @flare-engine/render-web@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [a9564a9]
- Updated dependencies [95e5338]
  - @flare-engine/render-web@0.4.17
  - @flare-engine/a11y@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/a11y@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/render-web@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/a11y@0.4.15
- @flare-engine/math@0.4.15
- @flare-engine/render-web@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [2becbe8]
  - @flare-engine/render-web@0.4.14
  - @flare-engine/a11y@0.4.14
  - @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
- Updated dependencies [b12959f]
  - @flare-engine/render-web@0.4.13
  - @flare-engine/a11y@0.4.13
  - @flare-engine/math@0.4.13
