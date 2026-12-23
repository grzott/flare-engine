import { Children, Fragment, type ReactNode } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { useTheme } from './theme.js';

export interface ListProps {
  children?: ReactNode;
  /** Gap between items in pixels. Defaults to theme.spacing.sm. */
  gap?: number;
  direction?: 'column' | 'row';
  style?: StyleProp<ViewStyle>;
}

/**
 * Vertical (or horizontal) stack with consistent gap. Thin container; the
 * focus manager handles navigation between interactive children.
 */
export function List({ children, gap, direction = 'column', style }: ListProps): ReactNode {
  const theme = useTheme();
  const g = gap ?? theme.spacing.sm;

  const items: ReactNode[] = [];
  let i = 0;
  // `Children.toArray` flattens nested arrays (e.g. a `{items.map(...)}` child
  // sitting alongside JSX siblings) and drops null/undefined/boolean, unlike a
  // manual `Array.isArray` split which only unwraps one level.
  const flat = Children.toArray(children);
  const seen = new Set<string>();
  for (const child of flat) {
    // `toArray` gives every element a key built from the caller's own (`.$id`) or,
    // without one, from its position (`.0`). Keying the wrapper by it keeps a child
    // mounted when a sibling before it is removed or moved. Text has no key.
    const key = typeof child === 'object' && 'key' in child ? child.key : null;
    // Only the first child to use a key gets it. A repeat falls back to its position,
    // which can never equal a `toArray` key (those start with `.`), so the wrappers
    // stay distinct siblings even when the caller's keys are not.
    const unique = typeof key === 'string' && !seen.has(key);
    if (unique) seen.add(key);
    const id = unique ? key : i;
    if (i > 0) {
      const spacerStyle: ViewStyle = direction === 'row' ? { width: g } : { height: g };
      items.push(<View key={`s-${id}`} style={spacerStyle} />);
    }
    items.push(<Fragment key={`i-${id}`}>{child}</Fragment>);
    i++;
  }

  return <View style={[{ flexDirection: direction }, style]}>{items}</View>;
}
