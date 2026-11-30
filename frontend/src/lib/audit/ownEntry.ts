/**
 * A table's own entry for a key read from the data, or undefined: never a member every object
 * inherits (`constructor`, `toString`, `__proto__`), which a query or a payload may name.
 */
export function own<V>(table: Readonly<Record<string, V>> | ReadonlyArray<V> | null | undefined, key: string | number): V | undefined {
  return table != null && Object.prototype.hasOwnProperty.call(table, key) ? (table as Record<string | number, V>)[key] : undefined;
}

/** Whether a translation key built from the data names an inherited member in one of its parts: never looked up. */
export function namesInheritedMember(key: string): boolean {
  return key.split(/[.:]/).some((segment) => segment === '__proto__' || Object.prototype.hasOwnProperty.call(Object.prototype, segment));
}
