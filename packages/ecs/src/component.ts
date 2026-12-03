/**
 * Component definition and factory.
 *
 * Components are plain data objects. A definition carries no id: each `World`
 * keys storage and query matching by the definition object itself.
 */

/** A unique component definition. */
export interface ComponentDef<T> {
  /** Component name for debugging. */
  readonly name: string;
  /** Create a new instance with default values. */
  create(): T;
}

/**
 * Define a new component type.
 *
 * @param name Debug name for the component.
 * @param defaults Factory function returning default values, or undefined for tag components.
 */
export function defineComponent<T = undefined>(name: string, defaults?: () => T): ComponentDef<T> {
  return {
    name,
    create: defaults ?? (() => undefined as T),
  };
}
