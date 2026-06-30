import { describe, expect, test } from "bun:test";
import { createValueObject } from "../value-object";

const validateMoney = (data: unknown) => {
  const d = data as Record<string, unknown>;
  if (typeof d.amount !== "number") throw new Error("amount must be number");
  if (typeof d.currency !== "string") throw new Error("currency must be string");
  return { amount: d.amount, currency: d.currency };
};

const Money = createValueObject({
  validate: validateMoney,
  actions: {
    add: (draft, other: { amount: number; currency: string }) => {
      if (draft.currency !== other.currency) throw new Error("Currency mismatch");
      draft.amount += other.amount;
    },
    multiply: (draft, factor: number) => {
      draft.amount *= factor;
    },
  },
  computed: {
    formatted: (state) => `${state.amount} ${state.currency}`,
  },
});

describe("ValueObject", () => {
  test("creates with valid data", () => {
    const m = Money.create({ amount: 100, currency: "USD" });
    expect(m.props.amount).toBe(100);
    expect(m.props.currency).toBe("USD");
  });

  test("throws on invalid data", () => {
    expect(() => Money.create({ amount: "bad", currency: "USD" })).toThrow();
    expect(() => Money.create({ amount: 100 })).toThrow();
  });

  test("structural equality", () => {
    const a = Money.create({ amount: 100, currency: "USD" });
    const b = Money.create({ amount: 100, currency: "USD" });
    const c = Money.create({ amount: 200, currency: "USD" });
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
    expect(a.equals(null)).toBe(false);
  });

  test("actions mutate state", () => {
    const m = Money.create({ amount: 100, currency: "USD" });
    m.actions.add({ amount: 50, currency: "USD" });
    expect(m.props.amount).toBe(150);
  });

  test("action throws on invariant violation", () => {
    const m = Money.create({ amount: 100, currency: "USD" });
    expect(() => m.actions.add({ amount: 50, currency: "EUR" })).toThrow("Currency mismatch");
  });

  test("computed properties work", () => {
    const m = Money.create({ amount: 42, currency: "EUR" });
    expect((m as any).formatted).toBe("42 EUR");
  });

  test("props are frozen", () => {
    const m = Money.create({ amount: 100, currency: "USD" });
    expect(() => {
      (m.props as any).amount = 999;
    }).toThrow();
  });

  test("no actions config works", () => {
    const Simple = createValueObject({
      validate: (d: unknown) => {
        const o = d as Record<string, unknown>;
        return { x: o.x as number };
      },
    });
    const s = Simple.create({ x: 5 });
    expect(s.actions).toBeDefined();
    expect(Object.keys(s.actions)).toHaveLength(0);
  });
});
