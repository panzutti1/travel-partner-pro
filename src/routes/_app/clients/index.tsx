import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useRows } from "@/lib/data";
import type { Client, ClientBalance } from "@/lib/types";
import { money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, PageHeader, StatusPill } from "@/components/app/ui";
import { ClientDialog } from "@/components/forms/client";

export const Route = createFileRoute("/_app/clients/")({
  head: () => ({ meta: [
    { title: "Clients — Valley X" },
    { name: "description", content: "Valley X clients workspace for travel operations." },
    { property: "og:title", content: "Clients — Valley X" },
    { property: "og:description", content: "Valley X clients workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ClientsPage,
});

function ClientsPage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const clients = useRows<Client>("clients", "clients", "select=*&order=name");
  const seeMoney = can("finance_manager", "finance_employee", "sales_manager", "auditor");
  const balances = useRows<ClientBalance>("client-balances", "client_balances", "select=*", seeMoney);
  const byId = useMemo(() => new Map((balances.data ?? []).map((b) => [b.client_id, b])), [balances.data]);

  return (
    <>
      <PageHeader
        title="Clients"
        description="Corporate accounts with prepaid balances or approved credit, and individual guests."
        actions={
          can(...TEAM.sales, ...TEAM.finance) && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="size-4" /> Add client
            </Button>
          )
        }
      />
      {clients.isLoading ? (
        <Loading />
      ) : clients.error ? (
        <ErrorBox error={clients.error} />
      ) : (
        <DataTable
          rows={clients.data ?? []}
          search={(c) => `${c.code} ${c.name} ${c.contact_name} ${c.email}`}
          href={(c) => `/clients/${c.id}`}
          columns={[
            { key: "name", header: "Client", cell: (c) => c.name, sortValue: (c) => c.name },
            { key: "code", header: "Code", cell: (c) => c.code },
            { key: "type", header: "Type", cell: (c) => (c.client_type === "corporate" ? "Corporate" : "Individual") },
            { key: "limit", header: "Credit limit", align: "right", cell: (c) => (Number(c.credit_limit) > 0 ? money(c.credit_limit) : "—") },
            ...(seeMoney
              ? [
                  {
                    key: "prepaid",
                    header: "Prepaid available",
                    align: "right" as const,
                    cell: (c: Client) => money(byId.get(c.id)?.prepaid_available ?? 0),
                    sortValue: (c: Client) => Number(byId.get(c.id)?.prepaid_available ?? 0),
                  },
                  {
                    key: "owes",
                    header: "Owes us",
                    align: "right" as const,
                    cell: (c: Client) => money(byId.get(c.id)?.receivable ?? 0),
                    sortValue: (c: Client) => Number(byId.get(c.id)?.receivable ?? 0),
                  },
                ]
              : []),
            { key: "status", header: "Status", cell: (c) => <StatusPill status={c.status} /> },
          ]}
        />
      )}
      {open && <ClientDialog open={open} onOpenChange={setOpen} />}
    </>
  );
}
