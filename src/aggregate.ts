import { deepFreeze } from "./utils";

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

interface SchemaLike<T> {
  parse(data: unknown): T;
}

interface TypeLike<T> {
  (data: unknown): T;
  infer?: T;
}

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
  name: string;
  /** Zod / Valibot schema. Type inference + auto-setters from .shape. */
  schema?: SchemaLike<TProps>;
  /** ArkType type. Fastest validation path. */
  type?: TypeLike<TProps>;
  /** Generic validate function. */
  validate?: (data: unknown) => TProps;
  entities?: TEntities;
  invariants: Array<(props: HydratedProps<TProps, TEntities>) => void>;
  actions: TActions;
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

// ── Helpers ─────────────────────────────────────────────────────────────

function resolveValidator<T>(config: {
  schema?: SchemaLike<T>;
  type?: TypeLike<T>;
  validate?: (data: unknown) => T;
}): (data: unknown) => T {
  if (config.schema) return (d) => config.schema!.parse(d);
  if (config.type) {
    const t = config.type as any;
    if (typeof t.assert === "function") return (d) => t.assert(d) as T;
    return (d) => config.type!(d);
  }
  if (config.validate) return config.validate;
  throw new Error(
    "Aggregate config must have one of: schema, type, or validate",
  );
}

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
  const validate = resolveValidator(config);

  class Aggregate {
    private constructor(props: HydratedProps<TProps, TEntities>) {
      aggregateProps.set(this, props);
      aggregateEvents.set(this, []);
    }

    static create(data: unknown) {
      const raw = validate(data);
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
          const draft = { ...current } as HydratedProps<TProps, TEntities>;

          const result = (fn as (...a: unknown[]) => any)(draft, ...args);

          if (result && (result as any).event) {
            const events = aggregateEvents.get(this) ?? [];
            events.push((result as any).event as IDomainEvent);
            aggregateEvents.set(this, events);
          }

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
