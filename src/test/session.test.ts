import { beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  getUser: vi.fn(),
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: sdk } }));
import { auth } from "@/features/auth/session";

describe("SDK session boundary", () => {
  beforeEach(() => vi.clearAllMocks());
  it("does not trust a stored session when identity verification fails", async () => {
    sdk.getUser.mockResolvedValue({ data: { user: null }, error: new Error("expired") });
    expect(await auth.init()).toBeNull();
    expect(sdk.getSession).not.toHaveBeenCalled();
  });
  it("restores only after verifying the identity", async () => {
    sdk.getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    const restored = { user: { id: "user" }, access_token: "test-token" };
    sdk.getSession.mockResolvedValue({ data: { session: restored }, error: null });
    expect(await auth.init()).toEqual(restored);
  });
  it("rejects failed sign-in rather than creating a session", async () => {
    sdk.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: new Error("invalid"),
    });
    await expect(auth.signIn("test@example.test", "wrong")).rejects.toThrow();
  });
  it("clears the current session after successful sign-out", async () => {
    sdk.signOut.mockResolvedValue({ error: null });
    await auth.signOut();
    expect(auth.session()).toBeNull();
  });
});
