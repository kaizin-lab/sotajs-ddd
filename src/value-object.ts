import { deepFreeze } from "./utils";

// ── Internal state storage ──────────────────────────────────────────────
const voProps = new WeakMap<object, unknown>();

// ── Types ────────────────────────────────────────────────────────────────

type ComputedGetters<TComputed> = TComputed extends Record<string, any>
  ? {
      [K in keyof TComputed]: TComputed[K] extends (state: any) => infer R
        ? R
        : never;
    }
  : {};

export interface ValueObjectConfig<
  TProps,
  TActions extends Record<string, (state: TProps, ...args: any[]) => void> = {},
  TComputed extends Record<string, (state: TProps) => any> = {},
> {
  /** Validates raw input and returns typed props. Throw on invalid data. */
  validate: (data: unknown) => TProps;
  /** Domain actions that mutate a draft copy of state. */
  actions?: TActions;
  /** Derived (computed) getters. */
  computed?: TComputed;
}

// ── Factory ──────────────────────────────────────────────────────────────

/**
 * Creates a Value Object class from a declarative config.
 *
 * Value Objects are defined by their attributes, not identity.
 * Two VOs with identical props are equal.
 *
 * @example
 * ```ts
 * const Money = createValueObject({
 *   validate: (d) => z.object({ amount: z.number(), currency: z.string() }).parse(d),
 *   actions: {
 *     add: (draft, other: { amount: number }) => { draft.amount += other.amount; },
 *   },
 * });
 * ```
 */
export function createValueObject<
  TProps,
  TActions extends Record<string, (state: TProps, ...args: any[]) => void> = {},
  TComputed extends Record<string, (state: TProps) => any> = {},
>(config: ValueObjectConfig<TProps, TActions, TComputed>) {
  class ValueObject {
    private constructor(props: TProps) {
      voProps.set(this, props);
    }

    static create(data: unknown): ValueObject {
      const parsed = config.validate(data);
      return new ValueObject(parsed);
    }

    get props(): Readonly<TProps> {
      const current = voProps.get(this) as TProps;
      return deepFreeze({ ...current } as object) as Readonly<TProps>;
    }

    equals(other?: ValueObject | null): boolean {
      if (!other) return false;
      return JSON.stringify(this.props) === JSON.stringify(other.props);
    }

    get actions(): {
      [K in keyof TActions]: (
        ...args: TActions[K] extends (state: TProps, ...args: infer P) => any
          ? P
          : never
      ) => void;
    } {
      const methods: Record<string, (...args: unknown[]) => void> = {};
      const actions = config.actions ?? ({} as TActions);

      for (const [name, fn] of Object.entries(actions)) {
        methods[name] = (...args: unknown[]) => {
          const current = voProps.get(this) as TProps;
          const draft = { ...current } as TProps;
          (fn as (...a: unknown[]) => void)(draft, ...args);
          voProps.set(this, draft);
        };
      }

      return methods as any;
    }
  }

  // Attach computed getters
  if (config.computed) {
    for (const key of Object.keys(config.computed)) {
      Object.defineProperty(ValueObject.prototype, key, {
        get() {
          const state = voProps.get(this) as TProps;
          return (config.computed as TComputed)[key](state);
        },
        enumerable: true,
        configurable: true,
      });
    }
  }

  type VOInstance = ValueObject & ComputedGetters<TComputed>;

  return ValueObject as {
    new (): never;
    create(data: unknown): VOInstance;
  };
}
