// ── Types ────────────────────────────────────────────────────────────────

export interface IDomainEvent {
  aggregateId: string;
  timestamp: Date;
}

type EntityClass = { create(data: unknown): any };

type EntitiesMap<TProps> = {
  [K in keyof TProps]?: EntityClass;
};

type HydratedProps<TProps, TEntities> = {
  [K in keyof TProps]: K extends keyof TEntities
    ? TEntities[K] extends EntityClass
      ? ReturnType<TEntities[K]["create"]>
      : TProps[K]
    : TProps[K];
};

export interface AggregateConfig<
  TProps extends { id: string },
  TEntities extends EntitiesMap<TProps>,
  TActions extends Record<
    string,
    (props: HydratedProps<TProps, TEntities>, ...args: any[]) => any
  >,
  TComputed extends Record<
    string,
    (props: HydratedProps<TProps, TEntities>) => any
  > = {},
> {
  /** Human-readable name for debugging. */
  name: string;
  /** Validates raw input and returns typed props. Throw on invalid data. */
  validate: (data: unknown) => TProps;
  /** Entity classes to hydrate nested data into. */
  entities?: TEntities;
  /** Invariants checked on creation and after every action. Throw on violation. */
  invariants: Array<(props: HydratedProps<TProps, TEntities>) => void>;
  /** Domain actions. Return `{ event }` to record a domain event. */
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

// ── Internal storage ────────────────────────────────────────────────────
const aggregateProps = new WeakMap<object, unknown>();
const aggregateEvents = new WeakMap<object, IDomainEvent[]>();

// ── Hydration helper ────────────────────────────────────────────────────

function hydrate<TProps, TEntities extends EntitiesMap<TProps>>(
  props: TProps,
  entities: TEntities | undefined,
): HydratedProps<TProps, TEntities> {
  if (!entities) return props as unknown as HydratedProps<TProps, TEntities>;

  const hydrated = { ...props } as Record<string, unknown>;
  for (const key of Object.keys(entities)) {
    const EntityClass = (entities as Record<string, EntityClass | undefined>)[key];
    const value = (props as Record<string, unknown>)[key];
    if (EntityClass && value) {
      hydrated[key] = EntityClass.create(value);
    }
  }
  return hydrated as unknown as HydratedProps<TProps, TEntities>;
}

// ── Factory ──────────────────────────────────────────────────────────────

/**
 * Creates an Aggregate class from a declarative config.
 *
 * Aggregates are the transactional boundary — they enforce invariants,
 * hydrate nested entities, and collect domain events.
 *
 * @example
 * ```ts
 * const Order = createAggregate({
 *   name: "Order",
 *   validate: (d) => z.object({ id: z.string(), items: z.array(...) }).parse(d),
 *   invariants: [(props) => { if (props.items.length === 0) throw ... }],
 *   actions: {
 *     addItem: (draft, item) => { draft.items.push(item); return { event: ... }; },
 *   },
 * });
 * ```
 */
export function createAggregate<
  TProps extends { id: string },
  TEntities extends EntitiesMap<TProps>,
  TActions extends Record<
    string,
    (props: HydratedProps<TProps, TEntities>, ...args: any[]) => any
  >,
  TComputed extends Record<
    string,
    (props: HydratedProps<TProps, TEntities>) => any
  > = {},
>(config: AggregateConfig<TProps, TEntities, TActions, TComputed>) {
  class Aggregate {
    private constructor(props: HydratedProps<TProps, TEntities>) {
      aggregateProps.set(this, props);
      aggregateEvents.set(this, []);
    }

    static create(data: unknown) {
      const raw = config.validate(data);
      const hydrated = hydrate(raw, config.entities);

      for (const inv of config.invariants) {
        inv(hydrated);
      }

      return new Aggregate(hydrated);
    }

    get id(): string {
      return (aggregateProps.get(this) as HydratedProps<TProps, TEntities>).id;
    }

    get props(): Readonly<TProps> {
      const hydrated = aggregateProps.get(this) as HydratedProps<
        TProps,
        TEntities
      >;
      const dehydrated: Record<string, unknown> = { ...hydrated };

      if (config.entities) {
        for (const key of Object.keys(config.entities)) {
          const val = (hydrated as Record<string, any>)[key];
          if (val && typeof val.props !== "undefined") {
            dehydrated[key] = val.props;
          } else if (val && typeof val.state !== "undefined") {
            dehydrated[key] = val.state;
          }
        }
      }

      return Object.freeze(dehydrated) as unknown as Readonly<TProps>;
    }

    /** @deprecated Use `.props` instead. */
    get state(): Readonly<TProps> {
      return this.props;
    }

    getPendingEvents(): IDomainEvent[] {
      const events = [...(aggregateEvents.get(this) ?? [])];
      aggregateEvents.set(this, []);
      return events;
    }

    clearEvents(): void {
      aggregateEvents.set(this, []);
    }

    get actions(): {
      [K in keyof TActions]: (
        ...args: TActions[K] extends (
          props: HydratedProps<TProps, TEntities>,
          ...args: infer P
        ) => any
          ? P
          : never
      ) => void;
    } {
      const methods: Record<string, (...args: unknown[]) => void> = {};

      for (const [name, fn] of Object.entries(config.actions)) {
        methods[name] = (...args: unknown[]) => {
          const current = aggregateProps.get(this) as HydratedProps<
            TProps,
            TEntities
          >;
          // Shallow copy
          const draft = { ...current } as HydratedProps<TProps, TEntities>;

          const result = (fn as (...a: unknown[]) => any)(draft, ...args);

          // Record domain event if action returned one
          if (result && (result as any).event) {
            const events = aggregateEvents.get(this) ?? [];
            events.push((result as any).event as IDomainEvent);
            aggregateEvents.set(this, events);
          }

          // Re-check invariants
          for (const inv of config.invariants) {
            inv(draft);
          }

          aggregateProps.set(this, draft);
        };
      }

      return methods as any;
    }
  }

  // Attach computed getters
  if (config.computed) {
    for (const key of Object.keys(config.computed)) {
      Object.defineProperty(Aggregate.prototype, key, {
        get() {
          const props = aggregateProps.get(this) as HydratedProps<
            TProps,
            TEntities
          >;
          return (config.computed as TComputed)[key](props);
        },
        enumerable: true,
        configurable: true,
      });
    }
  }

  type AggregateInstance = Aggregate & ComputedGetters<TComputed>;

  return Aggregate as {
    new (): never;
    create(data: unknown): AggregateInstance;
  };
}
