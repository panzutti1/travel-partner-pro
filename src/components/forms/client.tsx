import { useState } from "react";
import { useAction } from "@/lib/data";
import { useAuth } from "@/lib/auth";
import type { Client } from "@/lib/types";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

const EMPTY: Partial<Client> = {
  code: "",
  name: "",
  client_type: "corporate",
  tax_id: "",
  registration_no: "",
  contact_name: "",
  phone: "",
  email: "",
  billing_address: "",
  credit_limit: 0,
  payment_terms_days: 0,
  status: "active",
  notes: "",
};

export function ClientDialog({
  open,
  onOpenChange,
  client,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  client?: Partial<Client> | null;
  onSaved?: (id: string) => void;
}) {
  const { can } = useAuth();
  const canCredit = can("finance_manager");
  const [f, setF] = useState<Partial<Client>>(client ?? EMPTY);
  const save = useAction<{ p: Partial<Client> }, string>("save_client", {
    success: client?.id ? "Client saved" : "Client added",
    refresh: ["clients", "client-balances"],
    onDone: (id) => {
      onOpenChange(false);
      onSaved?.(id);
    },
  });
  const set = (k: keyof Client, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={client?.id ? `Edit ${client.name}` : "Add a client"}
      submitLabel={client?.id ? "Save client" : "Add client"}
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: f })}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr_10rem]">
        <TextField label="Code" value={f.code ?? ""} onChange={(e) => set("code", e.target.value)} required placeholder="ACME" />
        <TextField label="Name" value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} required />
        <SelectField label="Type" value={f.client_type} onChange={(e) => set("client_type", e.target.value)}>
          <option value="corporate">Corporate</option>
          <option value="individual">Individual</option>
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Contact person" value={f.contact_name ?? ""} onChange={(e) => set("contact_name", e.target.value)} />
        <TextField label="Phone" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
        <TextField label="Email" type="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
      </div>
      {f.client_type === "corporate" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Tax registration no." value={f.tax_id ?? ""} onChange={(e) => set("tax_id", e.target.value)} />
          <TextField label="Commercial registration" value={f.registration_no ?? ""} onChange={(e) => set("registration_no", e.target.value)} />
        </div>
      )}
      <TextField label="Billing address" value={f.billing_address ?? ""} onChange={(e) => set("billing_address", e.target.value)} />
      {f.client_type === "corporate" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Credit limit (EGP)"
            type="number"
            min={0}
            step="0.01"
            value={f.credit_limit ?? 0}
            onChange={(e) => set("credit_limit", Number(e.target.value))}
            disabled={!canCredit}
            hint={canCredit ? "0 means no credit: the client pays upfront or from prepaid balance." : "Only a finance manager can set credit."}
          />
          <TextField
            label="Payment terms (days)"
            type="number"
            min={0}
            value={f.payment_terms_days ?? 0}
            onChange={(e) => set("payment_terms_days", Number(e.target.value))}
            disabled={!canCredit}
          />
        </div>
      )}
      {client?.id && (
        <SelectField label="Status" value={f.status} onChange={(e) => set("status", e.target.value)}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
        </SelectField>
      )}
      <Field label="Notes">
        <Textarea rows={2} value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
      </Field>
    </FormDialog>
  );
}
