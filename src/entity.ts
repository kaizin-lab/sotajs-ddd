import { deepFreeze } from "./utils";

// ── Internal state storage ──────────────────────────────────────────────
const entityProps = new WeakMap<object, unknown>();

// ── Types ────────────────────────────────────────────────────────────────

export type PropertySetters<TProps extends { id: string }> = {
  [K in Exclude<keyof TProps, "id"> as `set${Capitalize<string & K>}`]: (
    value: TProps[K],
  ) => void;
};

/** A Zod-like schema — has a .parse() method. */
interface SchemaLike<T> {
  parse(data: unknown): T;
}

/** An ArkType-like type — callable as a function. */
interface TypeLike<T> {
  (data: unknown): T;
  infer?: T; // ArkType 2.x exposes .infer
}

export interface EntityConfig<
  TProps extends { id: string },
  TActions extends Record<string, (props: TProps, ...args: any[]) => void>,
  TComputed extends Record<string, (props: TProps) => any> = {},
> {
  /**
   * Zod / Valibot schema.
   * Provides automatic type inference + auto-setters via schema.shape.
   */
  schema?: SchemaLike<TProps>;
  /**
   * ArkType type.
   * Provides automatic type inference. Fastest validation path.
   */
  type?: TypeLike<TProps>;
  /**
   * Generic validate function. Use when schema/type are not provided,
   * or with any other validation library.
   */
  validate?: (data: unknown) => TProps;
  /** Domain actions that mutate a draft copy of props. */
  actions: TActions;
  /** Derived (computed) getters. */
  computed?: TComputed;
  /**
   * Self-contained invariants — business rules that must hold for this
   * entity's own state. Checked on create() and after every action().
   *
   * Unlike Aggregate invariants, these CANNOT reference nested entities
   * (there are none). For cross-entity consistency, use an Aggregate.
   */
  invariants?: Array<(props: TProps) => void>;
}

type ComputedGetters<TComputed> = TComputed extends Record<string, any>
  ? {
      [K in keyof TComputed]: TComputed[K] extends (props: any) => infer R
        ? R
        : never;
    }
  : {};

// ── Validation resolver ──────────────────────────────────────────────────

function resolveValidator<T>(config: {
  schema?: SchemaLike<T>;
  type?: TypeLike<T>;
  validate?: (data: unknown) => T;
}): (data: unknown) => T {
  if (config.schema) return (d) => config.schema!.parse(d);
  if (config.type) {
    // ArkType returns errors instead of throwing; use .assert() when available
    const t = config.type as any;
    if (typeof t.assert === "function") {
      return (d) => t.assert(d) as T;
    }
    return (d) => config.type!(d);
  }
  if (config.validate) return config.validate;
  throw new Error(
    "Entity config must have one of: schema, type, or validate",
  );
}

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

function resolveAutoSetters<TProps extends { id: string }>(
  config: EntityConfig<TProps, any, any>,
  validate: (data: unknown) => TProps,
): Record<string, (props: TProps, value: unknown) => void> {
  // Zod-like schema with .shape — introspect keys directly (zero overhead)
  if (config.schema && "shape" in (config.schema as any)) {
    const shape = (config.schema as any).shape as Record<string, unknown>;
    const sample = {} as Record<string, unknown>;
    sample.id = "any";
    for (const key of Object.keys(shape)) {
      if (key !== "id") sample[key] = undefined;
    }
    return generateSetters(sample) as any;
  }

  // Try validate({ id: "any" }) to discover keys
  try {
    const sample = validate({ id: "any" });
    return generateSetters(
      sample as unknown as Record<string, unknown>,
    ) as any;
  } catch {
    return {};
  }
}

// ── Factory ──────────────────────────────────────────────────────────────

/**
 * Creates an Entity class from a declarative config.
 *
 * Supports three validation modes:
 * - `schema` — Zod / Valibot (`.parse()`, auto-setters from `.shape`)
 * - `type` — ArkType (fastest, callable)
 * - `validate` — any custom function
 *
 * Self-contained invariants are checked on `create()` and after every action.
 * For cross-entity invariants, use {@link createAggregate}.
 *
 * @example Zod
 * ```ts
 * const User = createEntity({
 *   schema: z.object({
 *     id: z.string(),
 *     name: z.string(),
 *     status: z.enum(["active", "inactive"]),
 *     deactivatedAt: z.date().optional(),
 *   }),
 *   actions: {
 *     deactivate: (draft) => {
 *       draft.status = "inactive";
 *       draft.deactivatedAt = new Date();
 *     },
 *   },
 *   invariants: [
 *     (props) => {
 *       if (props.status === "inactive" && !props.deactivatedAt) {
 *         throw new Error("inactive user must have deactivatedAt");
 *       }
 *     },
 *   ],
 * });
 * ```
 *
 * @example ArkType
 * ```ts
 * const User = createEntity({
 *   type: type({
 *     id: "string",
 *     name: "string",
 *     status: "\"active\" | \"inactive\"",
 *     "deactivatedAt?": "Date",
 *   }),
 *   actions: {
 *     deactivate: (draft) => {
 *       draft.status = "inactive";
 *       draft.deactivatedAt = new Date();
 *     },
 *   },
 * });
 * ```
 */
export function createEntity<
  TProps extends { id: string },
  TActions extends Record<string, (props: TProps, ...args: any[]) => void>,
  TComputed extends Record<string, (props: TProps) => any> = {},
>(config: EntityConfig<TProps, TActions, TComputed>) {
  const validate = resolveValidator(config);
  const autoSetters = resolveAutoSetters(config, validate);

  const allActions = { ...config.actions, ...autoSetters } as Record<
    string,
    (props: TProps, ...args: any[]) => void
  >;

  class Entity {
    private constructor(props: TProps) {
      entityProps.set(this, props);
    }

    static create(data: unknown): Entity {
      const props = validate(data);

      if (config.invariants) {
        for (const inv of config.invariants) {
          inv(props);
        }
      }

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
          const draft = { ...current } as TProps;
          fn(draft, ...args);

          if (config.invariants) {
            for (const inv of config.invariants) {
              inv(draft);
            }
          }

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
    new (): never;
    create(data: unknown): EntityInstance;
  };
}
