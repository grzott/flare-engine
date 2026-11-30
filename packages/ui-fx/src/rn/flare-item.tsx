import { type ReactNode, useContext } from 'react';
import type { PresetRef } from '../core/registry';
import { ListScopeContext, useRowEnter } from '../runtime/list-rows';
import { FlareView } from './wrappers';

export interface FlareItemProps {
  /** The identity of the row's item. A cell that is given another one starts over. */
  itemKey: string;
  enter?: PresetRef;
  exit?: PresetRef;
  /** Keep the row mounted and hidden, holding its space, until a snapshot exit ends. */
  holdSpace?: boolean;
  children?: ReactNode;
}

function Item({ itemKey, enter, exit, holdSpace, children }: FlareItemProps): ReactNode {
  const scope = useContext(ListScopeContext);
  const played = useRowEnter(scope, itemKey, enter);
  return (
    <FlareView enter={played} exit={exit} holdSpace={holdSpace}>
      {children}
    </FlareView>
  );
}

/**
 * A list row keyed on the identity of its item: a `FlareView` around `children`.
 *
 * Inside a `FlareFlatList` it plays `enter` the first time `itemKey` is mounted in that list, and
 * not again when the list unmounts the row and mounts it back, as it does to a row scrolled away.
 * Anywhere else it plays `enter` once per mount. Either way a change of `itemKey` starts the row
 * over, which is what a recycled cell needs.
 *
 * `exit` plays when the nearest presence, the list's or a `FlarePresence`, loses the row.
 */
export function FlareItem(props: FlareItemProps): ReactNode {
  return <Item key={props.itemKey} {...props} />;
}
