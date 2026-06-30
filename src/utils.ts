/**
 * Recursively freezes an object and all its properties.
 * Internal utility — no external dependencies.
 */
export function deepFreeze<T extends object>(obj: T): Readonly<T> {
  Object.freeze(obj);

  for (const key of Object.keys(obj)) {
    const prop = (obj as Record<string, unknown>)[key];
    if (
      prop !== null &&
      typeof prop === "object" &&
      !Object.isFrozen(prop)
    ) {
      deepFreeze(prop as object);
    }
  }

  return obj;
}
