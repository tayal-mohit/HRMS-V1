import { describe, expect, it } from "vitest";
import { CreateRoleSchema, LoginSchema } from "../src/index.js";

describe("@hrms/contracts strict Zod validation", () => {
  it("rejects spoofed unknown keys like _CurrentUser or isAdmin on login", () => {
    const res = LoginSchema.safeParse({
      email: "user@acme.local",
      password: "Password@123",
      _CurrentUser: { employee: "cxo-id" },
    });
    expect(res.success).toBe(false);
  });

  it("enforces role code formatting and rank range 0..8", () => {
    expect(
      CreateRoleSchema.safeParse({
        code: "REGIONAL_HR",
        name: "Regional HR",
        rankLevel: 5,
      }).success
    ).toBe(true);

    expect(
      CreateRoleSchema.safeParse({
        code: "bad code",
        name: "Bad",
        rankLevel: 9,
      }).success
    ).toBe(false);
  });
});
