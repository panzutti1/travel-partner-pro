// Everything from the real auth module, except useAuth: a signed-in booking employee.
export * from "../../src/lib/auth.tsx";

export function useAuth() {
  return {
    loading: false,
    session: null,
    user: { id: "preview-user", email: "preview@example.com" },
    profile: { id: "preview-user", full_name: "Preview", is_active: true },
    roles: ["reservations"],
    permissions: ["hotel_bookings.manage", "receipts.create"],
    allows: () => true,
    refresh: async () => undefined,
    signOut: async () => undefined,
  } as never;
}
