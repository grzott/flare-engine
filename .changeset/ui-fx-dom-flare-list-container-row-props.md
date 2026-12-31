---
'@flare-engine/ui-fx': patch
---

`FlareList` of `./dom` takes props for its container and for its rows. `className`, `style` and every `aria-*` and `data-*` prop now go to the container element, so a class alone can lay the rows out, as a CSS grid for one, and the list can carry an `aria-label`. The new `rowProps` goes to the element of each row, the `<li>` or `<div>` around what `render` returns: either one object for every row, or a function of the row's item and key. Its type is the new `FlareListRowProps`, the attributes and handlers of an HTML element and `data-*`. `rowProps` cannot set a row's `enter`, `exit`, `ref` or `key`: the type refuses them and the list drops them. An exiting row is still `aria-hidden`, whatever `rowProps` says.

In development, `FlareList` now warns in the console when two items have the same key, once per key for each list. Only the first of them gets a row, as before; that is unchanged, and so is production, where nothing is logged.

`FlareListProps` now extends React's `AriaAttributes`, and every member it gained is optional, so code that compiled against it still does.

<!-- React's type, named for context; not a Flare export. -->
<!-- symbols-ok: AriaAttributes -->

Widens: ui-fx.dom: interface FlareListProps
