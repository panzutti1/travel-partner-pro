import { useState } from "react";
import { useAction } from "@/lib/data";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export type Hotel = {
  id: string;
  code: string;
  name: string;
  destination: string;
  address: string;
  category: string;
  contact_name: string;
  phone: string;
  email: string;
  is_contracted: boolean;
  contract_ref: string | null;
  contract_start: string | null;
  contract_end: string | null;
  payment_terms_days: number;
  currency: string;
  notes: string;
  status: string;
};

const EMPTY: Partial<Hotel> = {
  code: "",
  name: "",
  destination: "",
  address: "",
  category: "",
  contact_name: "",
  phone: "",
  email: "",
  is_contracted: false,
  contract_ref: "",
  contract_start: "",
  contract_end: "",
  payment_terms_days: 0,
  currency: "EGP",
  notes: "",
  status: "active",
};

export function HotelDialog({
  open,
  onOpenChange,
  hotel,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  hotel?: Partial<Hotel> | null;
}) {
  const [f, setF] = useState<Partial<Hotel>>(hotel ?? EMPTY);
  const save = useAction<{ p: Partial<Hotel> }>("save_hotel", {
    success: hotel?.id ? "Hotel saved" : "Hotel added",
    refresh: ["hotels"],
    onDone: () => onOpenChange(false),
  });
  const set = (k: keyof Hotel, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={hotel?.id ? `Edit ${hotel.name}` : "Add a hotel"}
      submitLabel={hotel?.id ? "Save hotel" : "Add hotel"}
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: f })}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <TextField label="Code" value={f.code ?? ""} onChange={(e) => set("code", e.target.value)} required placeholder="SHM01" />
        <TextField label="Hotel name" value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Destination" value={f.destination ?? ""} onChange={(e) => set("destination", e.target.value)} required placeholder="Sharm El Sheikh" />
        <TextField label="Category" value={f.category ?? ""} onChange={(e) => set("category", e.target.value)} placeholder="5-star resort" />
      </div>
      <TextField label="Address" value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Contact person" value={f.contact_name ?? ""} onChange={(e) => set("contact_name", e.target.value)} />
        <TextField label="Phone" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
        <TextField label="Email" type="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="contracted" checked={!!f.is_contracted} onCheckedChange={(v) => set("is_contracted", v === true)} />
        <Label htmlFor="contracted">Contracted hotel (negotiated rates)</Label>
      </div>
      {f.is_contracted && (
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Contract reference" value={f.contract_ref ?? ""} onChange={(e) => set("contract_ref", e.target.value)} />
          <TextField label="Contract start" type="date" value={f.contract_start ?? ""} onChange={(e) => set("contract_start", e.target.value)} />
          <TextField label="Contract end" type="date" value={f.contract_end ?? ""} onChange={(e) => set("contract_end", e.target.value)} />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          label="Payment terms (days after check-in)"
          type="number"
          min={0}
          value={f.payment_terms_days ?? 0}
          onChange={(e) => set("payment_terms_days", Number(e.target.value))}
        />
        <SelectField label="Currency" value={f.currency ?? "EGP"} onChange={(e) => set("currency", e.target.value)}>
          <option value="EGP">EGP</option>
          <option value="USD">USD</option>
          <option value="EUR">EUR</option>
        </SelectField>
        <SelectField label="Status" value={f.status ?? "active"} onChange={(e) => set("status", e.target.value)}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
        </SelectField>
      </div>
      <Field label="Notes">
        <Textarea value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} rows={2} />
      </Field>
    </FormDialog>
  );
}

