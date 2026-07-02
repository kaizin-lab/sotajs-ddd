# @sotajs/ddd

**Domain-Driven Design for TypeScript — four functions, zero lock-in.**

Tactical DDD was designed for Java/C# runtimes with nominal typing, real encapsulation, and synchronous transactional consistency. Node gives you none of that. `@sotajs/ddd` closes the gap: Entity, Aggregate, Value Object, and BrandedId — typed, safe, and zero dependencies.

```bash
npm install @sotajs/ddd
```

Works with Zod, ArkType, Valibot, or a plain validation function.

---

## Why

Without the library, a rich domain entity costs ~45 lines of boilerplate per class: private fields, getters, `Object.freeze`, `equals`, setters. At 20 entities, that's 900 lines nobody writes. Teams choose anemic models — not because they don't know better, but because "correct" is too expensive.

`@sotajs/ddd` makes correct cheaper than anemic.

---

## Quick start

### Entity — identity + behavior

```ts
import { z } from 'zod';
import { createEntity } from '@sotajs/ddd';

const UserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  bio: z.string().optional(),
});
type UserProps = z.infer<typeof UserSchema>;

const User = createEntity({
  schema: UserSchema,
  actions: {
    updateBio(state, bio: string) {
      state.bio = bio;
    },
    updateUsername(state, name: string) {
      state.username = name;
    },
  },
  computed: {
    displayName(props) {
      return props.username;
    },
  },
});
type User = ReturnType<typeof User.create>;

// Usage
const user = User.create({ id: '...', username: 'alice' });
user.actions.updateBio('new bio');
console.log(user.displayName); // 'alice'
// user.props.bio = 'x'; // TypeError: frozen
```

### Aggregate — transactional boundary

```ts
const Order = createAggregate({
  name: 'Order',
  schema: OrderSchema,
  invariants: [
    (props) => {
      if (props.status === 'confirmed' && props.amountPaid === 0)
        throw new Error('Cannot confirm unpaid order');
    },
  ],
  actions: {
    confirm(state) {
      state.status = 'confirmed';
    },
  },
});

// Invariants check on creation AND after every action
Order.create({ status: 'confirmed', amountPaid: 0 }); // Error!
```

### BrandedId — compile-time type safety

```ts
const UserId = createBrandedId({ brand: 'UserId', schema: z.string().uuid() });
const ProductId = createBrandedId({ brand: 'ProductId', schema: z.string().uuid() });

function assignToUser(id: ReturnType<typeof UserId.create>) {}
assignToUser(productIdInstance); // TypeScript error
```

### Value Object — structural equality

```ts
const Money = createValueObject({
  schema: z.object({ amount: z.number(), currency: z.string() }),
  actions: {
    add(state, other: MoneyProps) { state.amount += other.amount; },
  },
});

const a = Money.create({ amount: 100, currency: 'USD' });
const b = Money.create({ amount: 100, currency: 'USD' });
a.equals(b); // true — structural, not referential
```

---

## What we cover

| Construct | Provides |
|---|---|
| `createEntity` | Identity, typed actions, computed properties, auto-setters, deepFreeze |
| `createAggregate` | Required invariants, nested entity hydration, domain events (pull-based) |
| `createValueObject` | Structural equality, immutability, optional actions |
| `createBrandedId` | Compile-time nominal typing for IDs |

---

## What we don't cover (by design)

- **Repositories** — persistence belongs to infrastructure, not domain
- **Event dispatch** — events are pull-based (returned from actions), you decide when to dispatch
- **ORM integration** — library is ORM-agnostic. Works with Prisma/Drizzle/Knex via 2-line mapping. TypeORM decorators are structurally incompatible (see docs)
- **Optimistic locking** — infrastructure concern, not domain

See [sotajs.kaizin.pro](https://sotajs.kaizin.pro) for full documentation and patterns.

---

## Install

```bash
npm install @sotajs/ddd
```

Requirements: TypeScript ^5.0. Zero runtime dependencies.

Validators (optional, pick one):
- Zod (`npm install zod`)
- ArkType (`npm install arktype`)
- Valibot (`npm install valibot`)
- Or a plain `(data: unknown) => T` function

---

## License

MIT
