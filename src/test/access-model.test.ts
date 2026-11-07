import { describe, expect, it } from "vitest";
import { ACCESS_ROLES, canManageAccount, hasPermission } from "@/features/access/model";
import { rolesSchema } from "@/features/access/validation";

describe("Phase 1 access rules", () => {
  it("supports exactly the requested business roles (seven + HR + reservations manager)", () => {
    expect(Object.keys(ACCESS_ROLES)).toEqual([
      "system_administrator",
      "general_manager",
      "reservations_manager",
      "operations",
      "sales",
      "finance",
      "purchasing",
      "hr_manager",
      "viewer",
    ]);
  });
  it("does not infer cost access from sales record access", () => {
    expect(
      hasPermission(true, ["reservations.view", "payment_status.view"], "supplier_costs.view"),
    ).toBe(false);
  });
  it("does not infer write access from read-only access", () => {
    expect(hasPermission(true, ["workspace.view"], "receipts.create")).toBe(false);
  });
  it("denies deactivated accounts", () => {
    expect(hasPermission(false, ["users.roles"], "users.roles")).toBe(false);
  });
  it("prevents users from assigning their own elevated roles", () => {
    expect(canManageAccount("actor", "actor", true, ["users.roles"], "users.roles")).toBe(false);
  });
  it("permits authorized administration of another account", () => {
    expect(canManageAccount("actor", "target", true, ["users.roles"], "users.roles")).toBe(true);
  });
  it("rejects unapproved legacy roles", () => {
    expect(
      rolesSchema.safeParse({ userId: "bb05656c-e8fd-46cb-ad56-10e4164d2dc2", roles: ["owner"] })
        .success,
    ).toBe(false);
  });
});
