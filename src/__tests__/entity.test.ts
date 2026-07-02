import { describe, expect, test } from "bun:test";
import { createEntity } from "../entity";

// Simple inline validator (no zod needed)
const validateUser = (data: unknown) => {
  if (typeof data !== "object" || data === null) throw new Error("Not an object");
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") throw new Error("id must be string");
  if (typeof d.name !== "string") throw new Error("name must be string");
  if ("email" in d && typeof d.email !== "string") throw new Error("email must be string");
  return { id: d.id, name: d.name, email: d.email as string | undefined } as {
    id: string;
    name: string;
    email?: string;
  };
};

const User = createEntity({
  validate: validateUser,
  actions: {
    rename: (draft, newName: string) => {
      draft.name = newName;
    },
    setEmail: (draft, email: string) => {
      draft.email = email;
    },
  },
});

describe("Entity", () => {
  test("creates an entity with valid data", () => {
    const user = User.create({ id: "1", name: "Alice" });
    expect(user.id).toBe("1");
    expect(user.props.name).toBe("Alice");
    expect(user.props.email).toBeUndefined();
  });

  test("throws on invalid data", () => {
    expect(() => User.create({ id: 123, name: "Bob" })).toThrow();
    expect(() => User.create({ name: "NoId" })).toThrow();
    expect(() => User.create(null)).toThrow();
  });

  test("actions mutate state", () => {
    const user = User.create({ id: "2", name: "Bob" });
    user.actions.rename("Robert");
    expect(user.props.name).toBe("Robert");
  });

  test("multiple actions chain correctly", () => {
    const user = User.create({ id: "3", name: "Charlie", email: "old@test.com" });
    user.actions.rename("Charles");
    user.actions.setEmail("new@test.com");
    expect(user.props.name).toBe("Charles");
    expect(user.props.email).toBe("new@test.com");
  });

  test("auto-setters skip when validator is strict (requires all fields)", () => {
    // With a strict validator, auto-setters should not be generated
    // (calling validate({ id: "any" }) fails)
    const user = User.create({ id: "4", name: "Diana" });
    // setName should NOT exist — strict validator rejects { id: "any" }
    expect((user.actions as any).setName).toBeUndefined();
  });

  test("auto-setters generated when validator accepts bare { id }", () => {
    const LenientEntity = createEntity({
      validate: (data: unknown) => {
        const d = data as Record<string, unknown>;
        return {
          id: d.id as string,
          name: (d.name as string) ?? "unknown",
          age: (d.age as number) ?? 0,
        };
      },
      actions: {},
    });
    const e = LenientEntity.create({ id: "x", name: "Test", age: 25 });
    // Auto-setters should exist for non-id properties
    expect(typeof (e.actions as any).setName).toBe("function");
    expect(typeof (e.actions as any).setAge).toBe("function");
    (e.actions as any).setName("Updated");
    expect(e.props.name).toBe("Updated");
  });

  test("props are frozen (immutable)", () => {
    const user = User.create({ id: "5", name: "Eve" });
    expect(() => {
      (user.props as any).name = "Hacked";
    }).toThrow();
  });

  test("equals checks identity by id", () => {
    const a = User.create({ id: "1", name: "Alice" });
    const b = User.create({ id: "1", name: "Bob" });
    const c = User.create({ id: "2", name: "Alice" });
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
    expect(a.equals(null)).toBe(false);
  });

  test("computed properties work", () => {
    const UserWithComputed = createEntity({
      validate: validateUser,
      actions: {
        rename: (d, n: string) => { d.name = n; },
      },
      computed: {
        displayName: (props) => `${props.name} (${props.email ?? "no email"})`,
      },
    });
    const user = UserWithComputed.create({ id: "6", name: "Frank", email: "f@test.com" });
    expect((user as any).displayName).toBe("Frank (f@test.com)");
  });

  test("state getter (deprecated) == props", () => {
    const user = User.create({ id: "7", name: "Grace" });
    expect(user.state).toEqual(user.props);
  });
});

// ── Entity invariants ────────────────────────────────────────────────────

const UserWithInvariants = createEntity({
  validate: validateUser,
  actions: {
    rename: (draft, newName: string) => {
      draft.name = newName;
    },
    setEmail: (draft, email: string) => {
      draft.email = email;
    },
  },
  invariants: [
    (props) => {
      if (props.name.length === 0) throw new Error("name cannot be empty");
    },
    (props) => {
      if (props.email && !props.email.includes("@")) {
        throw new Error("email must contain @");
      }
    },
  ],
});

describe("Entity invariants", () => {
  test("create passes when invariants hold", () => {
    const user = UserWithInvariants.create({ id: "1", name: "Alice", email: "a@test.com" });
    expect(user.props.name).toBe("Alice");
  });

  test("create throws when invariant fails", () => {
    expect(() =>
      UserWithInvariants.create({ id: "2", name: "" }),
    ).toThrow("name cannot be empty");
  });

  test("action throws when it would violate invariant", () => {
    const user = UserWithInvariants.create({ id: "3", name: "Bob", email: "b@test.com" });
    expect(() => user.actions.rename("")).toThrow("name cannot be empty");
    // state must be unchanged after failed action
    expect(user.props.name).toBe("Bob");
  });

  test("action passes when invariants hold", () => {
    const user = UserWithInvariants.create({ id: "4", name: "Charlie", email: "c@test.com" });
    user.actions.setEmail("new@test.com");
    expect(user.props.email).toBe("new@test.com");
  });

  test("state is rolled back on invariant failure", () => {
    const user = UserWithInvariants.create({ id: "5", name: "Diana", email: "d@test.com" });
    try {
      user.actions.setEmail("invalid");
    } catch (_) {
      // invariant failed — email must be the old value
    }
    expect(user.props.email).toBe("d@test.com");
  });
});

// ── ArkType mode ─────────────────────────────────────────────────────────

import { type } from "arktype";

const UserAT = createEntity({
  type: type({ id: "string", name: "string", "email?": "string" }),
  actions: {
    rename: (draft, newName: string) => {
      draft.name = newName;
    },
  },
  computed: {
    displayName: (props) => `${props.name} (${props.email ?? "no email"})`,
  },
});

describe("Entity (ArkType)", () => {
  test("creates and infers types from ArkType", () => {
    const user = UserAT.create({ id: "1", name: "Alice" });
    expect(user.id).toBe("1");
    expect(user.props.name).toBe("Alice");
    // email is optional
    expect(user.props.email).toBeUndefined();
  });

  test("throws on invalid data", () => {
    // ArkType coerces and strips unknown props by default.
    // Use a missing required field to trigger a real error.
    expect(() => UserAT.create({ name: "Bob" } as any)).toThrow();
  });

  test("actions mutate state", () => {
    const user = UserAT.create({ id: "2", name: "Bob" });
    user.actions.rename("Robert");
    expect(user.props.name).toBe("Robert");
  });

  test("computed properties work", () => {
    const user = UserAT.create({ id: "3", name: "Charlie", email: "c@test.com" });
    expect((user as any).displayName).toBe("Charlie (c@test.com)");
  });

  test("props are frozen", () => {
    const user = UserAT.create({ id: "4", name: "Diana" });
    expect(() => { (user.props as any).name = "Hacked"; }).toThrow();
  });

  test("equals by id", () => {
    const a = UserAT.create({ id: "x", name: "A" });
    const b = UserAT.create({ id: "x", name: "B" });
    expect(a.equals(b)).toBe(true);
  });
});

// ── Zod mode ─────────────────────────────────────────────────────────────

import { z } from "zod";

const UserZ = createEntity({
  schema: z.object({ id: z.string(), name: z.string(), email: z.string().email().optional() }),
  actions: {
    rename: (draft, newName: string) => {
      draft.name = newName;
    },
  },
  computed: {
    displayName: (props) => `${props.name} (${props.email ?? "no email"})`,
  },
});

describe("Entity (Zod)", () => {
  test("creates and infers types from Zod schema", () => {
    const user = UserZ.create({ id: "1", name: "Alice" });
    expect(user.id).toBe("1");
    expect(user.props.name).toBe("Alice");
  });

  test("throws on invalid data (wrong type + failed email)", () => {
    expect(() => UserZ.create({ id: "2", name: "Bob", email: "not-an-email" })).toThrow();
  });

  test("auto-setters from schema.shape", () => {
    const user = UserZ.create({ id: "3", name: "Charlie" });
    // Zod schemas have .shape — auto-setters should be generated
    expect(typeof (user.actions as any).setName).toBe("function");
    (user.actions as any).setName("Charles");
    expect(user.props.name).toBe("Charles");
  });

  test("computed works", () => {
    const user = UserZ.create({ id: "4", name: "Diana", email: "d@test.com" });
    expect((user as any).displayName).toBe("Diana (d@test.com)");
  });
});
