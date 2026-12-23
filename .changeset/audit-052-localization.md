---
'@flare-engine/localization': patch
---

`LocalizationManager.t` pluralises a message taken from the fallback table with the fallback locale's rules. It used the active locale's rules for text in the fallback language: with an English fallback under an active `ru`, `{count, plural, one {# item} other {# items}}` gave "21 item"; under an active `fr` it gave "0 item" and "1.5 item". Those now read "21 items", "0 items" and "1.5 items". A message the active table has, and a key found in neither table, are formatted with the active locale as before.

A plural count that is not a number no longer selects as 0. `formatMessage` read an empty or blank string as 0, so `{n, plural, =0 {none} other {# items}}` with `n: ''` gave "none". It now takes the `other` branch and renders `#` as nothing, as any other non-numeric string already did. The same holds for values outside `string | number` passed from untyped code: `null`, `false` and `[]` were read as 0 and `true` as 1. Any other object takes `other` as well, including a one-element array and an object with a `valueOf` method, which used to count as the number they convert to. A numeric string, with or without spaces around it, still reads as its number, and so do a `bigint` and a boxed number or string.

A locale code that is a key of `Object.prototype` no longer finds something that is not a table or a plural rule:

- `pluralCategory('constructor', n)`, also with a region as in `constructor-PL`, returned a `Number` object. It now uses the English rule, like any unknown locale.
- After `setLocale('constructor')` or `setLocale('__proto__')`, `has()` was true for keys such as `name` and `toString`, and `t('name')` returned "Object". The manager now finds no table for such a locale, so `has()` and `t()` go to the fallback table and then to the raw key. The same holds for a fallback locale.
- `setTable('__proto__', table)` replaced the prototype of the manager's table map. It now installs an ordinary table that `availableLocales()` lists.

<!-- symbols-ok: __proto__, Object.prototype, valueOf -->
