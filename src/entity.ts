import { deepFreeze } from "./utils";

// ── Internal state storage ──────────────────────────────────────────────
const entityProps = new WeakMap<object, unknown>();

// ── Types ────────────────────────────────────────────────────────────────

export type PropertySetters<TProps extends { id: string }> = {
  [K in Exclude<keyof TProps, "id"> as `set${Capitalize<string & K>}`]: (
    value: TProps[K],
  ) => void;
};

export interface EntityConfig<
  TProps extends { id: string },
  TActions extends Record<string, (props: TProps, ...args: any[]) => void>,
  TComputed extends Record<string, (props: TProps) => any> = {},
> {
  /** Validates raw input and returns typed props. Throw on invalid data. */
  validate: (data: unknown) => TProps;
  /** Domain actions that mutate a draft copy of props. */
  actions: TActions;
  /** Derived (computed) getters. */
  computed?: TComputed;
}

type ComputedGetters<TComputed> = TComputed extends Record<string, any>
  ? {
      [K in keyof TComputed]: TComputed[K] extends (props: any) => infer R
        ? R
        : never;
    }
  : {};

// ── Auto-setters ─────────────────────────────────────────────────────────

function generateSetters<TProps extends Record<string, unknown>>(
  sample: TProps,
): Record<string, (props: TProps, value: unknown) => void> {
  const setters: Record<string, (props: TProps, value: unknown) => void> = {};

  for (const key of Object.keys(sample)) {
    if (key === "id") continue;
    const capitalizedKey = key.charAt(0).toUpperCase() + key.slice(1);
    const setterName = `set${capitalizedKey}`;
    setters[setterName] = (draft: TProps, value: unknown) => {
      (draft as Record<string, unknown>)[key] = value;
    };
  }

  return setters;
}

// ── Factory ──────────────────────────────────────────────────────────────

/**
 * Creates an Entity class from a declarative config.
 *
 * Entities have identity (id) and mutable state, changed only through
 * defined actions. Zero runtime dependencies — all state management
 * is done with plain objects and shallow copies.
 *
 * @example
 * ```ts
 * import { z } from "zod";
 *
 * const User = createEntity({
 *   validate: (data) => z.object({ id: z.string(), name: z.string() }).parse(data),
 *   actions: {
 *     rename: (draft, name: string) => { draft.name = name; },
 *   },
 * });
 * ```
 */
export function createEntity<
  TProps extends { id: string },
  TActions extends Record<string, (props: TProps, ...args: any[]) => void>,
  TComputed extends Record<string, (props: TProps) => any> = {},
>(config: EntityConfig<TProps, TActions, TComputed>) {
  // Try to infer property keys from a minimal sample.
  // If the validator rejects a bare { id } object, auto-setters
  // are skipped — users can define setters explicitly in actions.
  let autoSetters: Record<string, (props: TProps, value: unknown) => void> = {};
  try {
    const sample = config.validate({ id: "any" });
    autoSetters = generateSetters(
      sample as unknown as Record<string, unknown>,
    ) as Record<string, (props: TProps, value: unknown) => void>;
  } catch {
    // Validator is strict; no auto-setters.
  }

  const allActions = { ...config.actions, ...autoSetters } as Record<
    string,
    (props: TProps, ...args: any[]) => void
  >;

  class Entity {
    private constructor(props: TProps) {
      entityProps.set(this, props);
    }

    static create(data: unknown): Entity {
      const props = config.validate(data);
      return new Entity(props);
    }

    get id(): string {
      return (entityProps.get(this) as TProps).id;
    }

    get props(): Readonly<TProps> {
      const current = entityProps.get(this) as TProps;
      return deepFreeze({ ...current });
    }

    /** @deprecated Use `.props` instead. */
    get state(): Readonly<TProps> {
      return this.props;
    }

    equals(other?: Entity | null): boolean {
      if (!other) return false;
      return this.id === other.id;
    }

    get actions(): {
      [K in keyof typeof allActions]: (
        ...args: (typeof allActions)[K] extends (
          props: TProps,
          ...args: infer P
        ) => any
          ? P
          : never
      ) => void;
    } {
      const actionMethods: Record<string, (...args: unknown[]) => void> = {};

      for (const [name, fn] of Object.entries(allActions)) {
        actionMethods[name] = (...args: unknown[]) => {
          const current = entityProps.get(this) as TProps;
          // Shallow copy — actions mutate this draft:
          const draft = { ...current } as TProps;
          fn(draft, ...args);
          entityProps.set(this, draft);
        };
      }

      return actionMethods as any;
    }
  }

  // Attach computed getters to prototype
  if (config.computed) {
    for (const key of Object.keys(config.computed)) {
      Object.defineProperty(Entity.prototype, key, {
        get() {
          const props = entityProps.get(this) as TProps;
          return (config.computed as TComputed)[key](props);
        },
        enumerable: true,
        configurable: true,
      });
    }
  }

  type EntityInstance = Entity & ComputedGetters<TComputed>;

  return Entity as unknown as {
    new (): never; // private constructor
    create(data: unknown): EntityInstance;
  };
}
