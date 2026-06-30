# @sotajs/ddd

**Zero-dependency** TypeScript library for Domain-Driven Design building blocks:
`Entity`, `Aggregate`, `Value Object`, and `BrandedId`.

No framework, no DI container, no Zod, no Immer — just pure TypeScript with a
declarative factory API. Bring your own validator (Zod, Valibot, TypeBox, or a
hand-written function).

## Install

```bash
npm install @sotajs/ddd
```

## Quick Start

### Entity

Entities are objects with identity (`id`) and mutable state, changed only
through defined actions.

```ts
import { createEntity } from "@sotajs/ddd";
import { z } from "zod"; // optional — any validator works

const User = createEntity({
  validate: (data) =>
    z.object({ id: z.string(), name: z.string(), email: z.string().optional() }).parse(data),
  actions: {
    rename: (draft, newName: string) => { draft.name = newName; },
    setEmail: (draft, email: string) => { draft.email = email; },
  },
  computed: {
    displayName: (props) => `${props.name} <${props.email ?? "no email"}>`,
  },
});

const user = User.create({ id: "1", name: "Alice" });
user.actions.rename("Alicia");
console.log(user.props.name); // "Alicia"
console.log(user.equals(other)); // identity-based equality
```

### Value Object

Value Objects are defined by their attributes, not identity. Two VOs with the
same props are equal.

```ts
import { createValueObject } from "@sotajs/ddd";

const Money = createValueObject({
  validate: (data) => {
    const d = data as { amount: number; currency: string };
    if (d.amount < 0) throw new Error("Amount must be >= 0");
    return d;
  },
  actions: {
    add: (draft, other: { amount: number; currency: string }) => {
      if (draft.currency !== other.currency) throw new Error("Currency mismatch");
      draft.amount += other.amount;
    },
  },
  computed: {
    formatted: (state) => `${state.amount} ${state.currency}`,
  },
});

const a = Money.create({ amount: 100, currency: "USD" });
const b = Money.create({ amount: 100, currency: "USD" });
console.log(a.equals(b)); // true — structural equality
```

### Aggregate

Aggregates are the transactional boundary. They enforce invariants, hydrate
nested entities, and collect domain events.

```ts
import { createAggregate } from "@sotajs/ddd";

const Order = createAggregate({
  name: "Order",
  validate: (data) => {
    const d = data as { id: string; items: { productId: string; quantity: number }[] };
    return { id: d.id, items: d.items, status: "pending" as const };
  },
  invariants: [
    (props) => { if (props.items.length === 0) throw new Error("Must have ≥ 1 item"); },
  ],
  actions: {
    addItem: (draft, item) => { draft.items.push(item); },
    ship: (draft) => {
      if (draft.status !== "pending") throw new Error("Already shipped");
      draft.status = "shipped";
      return { event: { aggregateId: draft.id, timestamp: new Date() } };
    },
  },
  computed: {
    itemCount: (props) => props.items.length,
  },
});

const order = Order.create({ id: "o1", items: [{ productId: "p1", quantity: 2 }] });
order.actions.ship();
const events = order.getPendingEvents(); // [{ aggregateId: "o1", timestamp: ... }]
```

### BrandedId

Prevents mixing up different ID types at compile time.

```ts
import { createBrandedId } from "@sotajs/ddd";

const UserId = createBrandedId({
  brand: "UserId",
  validate: (v) => { if (!v) throw new Error("empty"); return v; },
});

const ProductId = createBrandedId({
  brand: "ProductId",
  validate: (v) => v,
});

const uid = UserId.create("abc-123");
const pid = ProductId.create("abc-123");
// uid and pid are incompatible types despite same value
```

## Why zero dependencies?

This library is the DDD core extracted from [sotajs](https://github.com/jefo/sotajs)
— the framework provides ports/adapters, DI, and application wiring. `@sotajs/ddd`
is the pure building blocks: nothing is called, nothing is imported at runtime
except your own validator.

Use it with any validator, any framework, or plain Node.js.

## License

MIT
