import { describe, expect, test } from "bun:test";
import { createBrandedId } from "../branded-id";

const UserId = createBrandedId({
  brand: "UserId",
  validate: (v: string) => {
    if (v.length === 0) throw new Error("UserId cannot be empty");
    return v;
  },
});

const ProductId = createBrandedId({
  brand: "ProductId",
  validate: (v: string) => v, // accept anything non-empty
});

describe("BrandedId", () => {
  test("creates with valid string", () => {
    const id = UserId.create("abc-123");
    expect(id.value).toBe("abc-123");
    expect(id.toString()).toBe("abc-123");
    expect(JSON.stringify(id)).toBe('"abc-123"');
  });

  test("throws on invalid input", () => {
    expect(() => UserId.create("")).toThrow("UserId cannot be empty");
  });

  test("equals by value", () => {
    const a = UserId.create("x");
    const b = UserId.create("x");
    const c = UserId.create("y");
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
  });

  test("creates distinct types for different brands", () => {
    const uid = UserId.create("shared-id");
    const pid = ProductId.create("shared-id");
    expect(uid.value).toBe("shared-id");
    expect(pid.value).toBe("shared-id");
  });

  test("custom validate can sanitize", () => {
    const TrimmedId = createBrandedId({
      brand: "Trimmed",
      validate: (v: string) => v.trim().toLowerCase(),
    });
    const id = TrimmedId.create("  HELLO  ");
    expect(id.value).toBe("hello");
  });
});
