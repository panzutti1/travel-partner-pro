import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SupplierProfile } from "@/features/suppliers/model";

const rpc = vi.fn(async (..._a: unknown[]) => ({ data: {}, error: null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a) },
}));

import { PoolMoveDialog } from "@/features/suppliers/SupplierMoney";

const p = {
  party: { id: "s1", name: "رواية" },
  pools: [{ currency: "EGP", balance: 5000, insurance: 7500 }],
  opening: [],
} as unknown as SupplierProfile;

function open() {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PoolMoveDialog p={p} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}
const fill = (amount: string, reason: string) => {
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: amount } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: reason } });
  fireEvent.click(screen.getByRole("button", { name: "حوّل" }));
};

afterEach(() => {
  cleanup();
  rpc.mockClear();
});

describe("«حوّل بين الرصيد والتأمين»", () => {
  it("moves from the balance by default", async () => {
    const onClose = open();
    fill("1000", "ضمان");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith(
      "supplier_pool_move",
      expect.objectContaining({ _party: "s1", _currency: "EGP", _from: "balance", _amount: 1000 }),
    );
  });
  it("moves the other way", async () => {
    const onClose = open();
    fireEvent.click(screen.getByRole("button", { name: "من التأمين للرصيد" }));
    fill("7500", "رجوع");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith(
      "supplier_pool_move",
      expect.objectContaining({ _from: "insurance", _amount: 7500 }),
    );
  });
  it("refuses more than the pool", async () => {
    open();
    fill("5000.01", "زيادة");
    expect(await screen.findByText(/المبلغ أكبر من الرصيد/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});
