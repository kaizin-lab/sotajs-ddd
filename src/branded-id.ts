// ── Types ───────────────────────────────────────────────────────────────

interface SchemaLike<T> {
  parse(data: unknown): T;
}

interface TypeLike<T> {
  (data: unknown): T;
  infer?: T;
}

export interface BrandedIdConfig {
  /** A unique brand string literal for TypeScript branding. */
  brand: string;
  /** Zod / Valibot schema for the ID value. */
  schema?: SchemaLike<string>;
  /** ArkType type for the ID value. Fastest. */
  type?: TypeLike<string>;
  /** Generic validate function. */
  validate?: (value: string) => string;
}

function resolveValidator(config: BrandedIdConfig): (value: string) => string {
  if (config.schema) return (v) => config.schema!.parse(v) as string;
  if (config.type) {
    const t = config.type as any;
    if (typeof t.assert === "function") return (v) => t.assert(v) as string;
    return (v) => config.type!(v) as string;
  }
  if (config.validate) return config.validate;
  throw new Error(
    "BrandedId config must have one of: schema, type, or validate",
  );
}

/**
 * Creates a BrandedId class — typed identity wrappers.
 *
 * Supports three validation modes:
 * - `schema` — Zod / Valibot (`.parse()`)
 * - `type` — ArkType (callable, fastest)
 * - `validate` — custom function
 *
 * @example ArkType
 * ```ts
 * const UserId = createBrandedId({
 *   brand: "UserId",
 *   type: type("string"),
 * });
 * ```
 */
export function createBrandedId(config: BrandedIdConfig) {
  const validate = resolveValidator(config);

  type Branded = string & { readonly __brand: typeof config.brand };

  class BrandedId {
    public readonly value: Branded;

    private constructor(value: Branded) {
      this.value = value;
    }

    static create(raw: string): BrandedId {
      const validated = validate(raw);
      return new BrandedId(validated as Branded);
    }

    equals(other: BrandedId): boolean {
      return this.value === other.value;
    }

    toString(): string {
      return this.value;
    }

    toJSON(): string {
      return this.value;
    }
  }

  return BrandedId as {
    new (): never;
    create(value: string): BrandedId;
  } & { readonly __brand: typeof config.brand };
}
