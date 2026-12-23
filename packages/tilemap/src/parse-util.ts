/** How a malformed value reads in an error message: `null`, `array`, or its `typeof`. */
export function describeValue(value: unknown): string {
  if (value === null) return 'null';
  return Array.isArray(value) ? 'array' : typeof value;
}

/**
 * Set `bag[key]` as an own property. Plain assignment of the key `__proto__`
 * would replace the bag's prototype instead of storing an entry.
 */
export function setOwn(bag: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(bag, key, { value, enumerable: true, writable: true, configurable: true });
}
