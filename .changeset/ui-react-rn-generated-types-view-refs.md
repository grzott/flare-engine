---
'@flare-engine/ui': patch
'@flare-engine/react': patch
---

**Fixed:** the `ref` props of `Button`, `Panel` and `Label` typecheck under React Native's
generated types, which React Native 0.88 exports by default and earlier versions ship under the
`react-native-strict-api` condition (#880). There `View` and `Text` are function components, so
`Ref<View>` and `Ref<Text>` described the component and not the mounted view, and a
`useRef<ComponentRef<typeof View>>(null)` given to `Button` or `Panel` failed with TS2322.

- **ui.** `ButtonProps['ref']` and `PanelProps['ref']` are now `Ref<ComponentRef<typeof View>>`,
  and `LabelProps['ref']` is `Ref<ComponentRef<typeof Text>>`. Under the default types, where
  `View` and `Text` are classes, these are the same types as before, so a `RefObject<View | null>`
  or a `(view: View | null) => void` still passes. Only the types changed; the same ref reaches the
  same root element.
- **react.** No published type changed. `GameView`'s internal container ref is typed the same way,
  so the package's own source typechecks under the generated types.

Checked against the generated types of React Native 0.83.6, the version the repo installs, where
both packages' `typecheck` now also runs under that condition. React Native 0.88 itself was not
installed for this change.
