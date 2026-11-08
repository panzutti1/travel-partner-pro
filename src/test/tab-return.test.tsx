// Back to the tab after a few minutes: Supabase re-announces SIGNED_IN for the same user.
// The workspace must stay mounted (a booking half typed is not lost); a different user still resets.
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  listener: null as null | ((event: string, session: unknown) => void),
  getUser: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
}));
const rows = (data: unknown) => {
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: () => Promise.resolve({ data, error: null }),
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok),
  };
  return q;
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: sdk,
    from: (t: string) =>
      t === "profiles"
        ? rows({ id: "u1", full_name: "Moaz", email: "m@x.test", is_active: true })
        : t === "access_assignments"
          ? rows([{ role_code: "general_manager" }])
          : rows([{ role_code: "general_manager", permission: "workspace.view" }]),
  },
}));
import { AuthProvider, useAuth } from "@/lib/auth";

let mounts = 0;
function Form() {
  const [text] = useState(() => {
    mounts++;
    return "half a booking";
  });
  return <p>{text}</p>;
}
function Gate() {
  const { ready, profile } = useAuth();
  if (!ready) return <p>جارٍ التحقق من الحساب…</p>;
  return profile ? <Form /> : <p>no profile</p>;
}
const session = (id: string) => ({ user: { id }, access_token: "t" });
const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("returning to the tab", () => {
  beforeEach(() => {
    mounts = 0;
    sdk.onAuthStateChange.mockImplementation((cb) => {
      sdk.listener = cb;
      return { data: { subscription: { unsubscribe: () => {} } } };
    });
    sdk.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    sdk.getSession.mockResolvedValue({ data: { session: session("u1") }, error: null });
  });

  const mount = async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Gate />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await tick();
    await tick();
    expect(screen.getByText("half a booking")).toBeTruthy();
    expect(mounts).toBe(1);
  };

  it("keeps the page mounted when the same user is signed in again", async () => {
    await mount();
    await act(async () => sdk.listener!("SIGNED_IN", session("u1")));
    await tick();
    await tick();
    expect(screen.queryByText("جارٍ التحقق من الحساب…")).toBeNull();
    expect(screen.getByText("half a booking")).toBeTruthy();
    expect(mounts).toBe(1);
  });

  it("keeps the page when the quiet re-check fails (offline for a moment)", async () => {
    await mount();
    sdk.getUser.mockRejectedValueOnce(new Error("offline"));
    await act(async () => sdk.listener!("SIGNED_IN", session("u1")));
    await tick();
    expect(screen.getByText("half a booking")).toBeTruthy();
    expect(mounts).toBe(1);
  });

  it("a different user still starts over", async () => {
    await mount();
    sdk.getUser.mockResolvedValue({ data: { user: { id: "u2" } }, error: null });
    await act(async () => sdk.listener!("SIGNED_IN", session("u2")));
    await tick();
    await tick();
    expect(mounts).toBe(2);
  });
});
