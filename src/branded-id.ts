/**
 * A BrandedId is a typed wrapper around a string ID value.
 *
 * It prevents accidentally mixing up different ID types
 * (e.g., passing a UserId where a ProductId is expected).
 *
 * Zero dependencies — the `validate` callback lets you plug in
 * any validation library or write a plain function.
 *
 * @example
 * ```ts
 * const UserId = createBrandedId("UserId", (v: string) => {
 *   if (!/^[a-z0-9-]+$/.test(v)) throw new Error("Invalid UserId");
 *   return v;
 * });
 * ```
 */

export interface BrandedIdConfig {
  /** A unique brand string literal for TypeScript branding. */
  brand: string;
  /** Validates the raw string and returns a sanitized value. Throw on invalid. */
  validate: (value: string) => string;
}

export function createBrandedId(config: BrandedIdConfig) {
  type Branded = string & { readonly __brand: typeof config.brand };

  class BrandedId {
    public readonly value: Branded;

    private constructor(value: Branded) {
      this.value = value;
    }

    static create(raw: string): BrandedId {
      const validated = config.validate(raw);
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

  // Expose brand for type-level usage
  type IdType = BrandedId;

  return BrandedId as {
    new (): never;
    create(value: string): IdType;
  } & { readonly __brand: typeof config.brand };
}
