// «المدير العام · مسؤول الحجوزات · المحاسب» (owner 2026-11-30): optional name + phone of each — the fields for the
// «add» forms, and a card with an edit dialog for the customer / supplier / hotel pages.
import { useState } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Crown, Pencil, Phone, Receipt, UserCog, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError } from "@/features/master-data/components";
import {
  KEY_LABEL,
  KEY_ROLES,
  allKeys,
  keysProblem,
  readKeys,
  type KeyContacts,
  type KeyPerson,
  type KeyRole,
} from "./key-contacts";

const ICON: Record<KeyRole, LucideIcon> = {
  gm: Crown,
  reservations_head: UserCog,
  accountant: Receipt,
};

export const keyContactsKey = (party: string | null, hotel: string | null) =>
  ["md", "key-contacts", party ?? "", hotel ?? ""] as const;

export function keyContactsQuery(party: string | null, hotel: string | null = null) {
  return queryOptions({
    queryKey: keyContactsKey(party, hotel),
    queryFn: async (): Promise<KeyContacts> => {
      const r = await supabase.rpc(
        "party_key_contacts" as never,
        {
          _party: party,
          _hotel: hotel,
        } as never,
      );
      if (r.error) throw new Error(r.error.message || "تعذر تحميل المسؤولين.");
      return readKeys(r.data);
    },
    enabled: Boolean(party || hotel),
  });
}

/** saves the people given (a key left out stays as it is; both fields empty = cleared) */
export async function saveKeyContacts(
  party: string | null,
  contacts: Partial<KeyContacts>,
  hotel: string | null = null,
): Promise<KeyContacts> {
  const r = await supabase.rpc(
    "party_key_contacts_save" as never,
    {
      _party: party,
      _contacts: contacts,
      _hotel: hotel,
    } as never,
  );
  if (r.error) throw new Error(r.error.message || "تعذر حفظ المسؤولين.");
  return readKeys(r.data);
}

/** the three people as form fields (name + phone each), all optional */
export function KeyContactsFields({
  value,
  onChange,
  title = "المسؤولين (اختياري)",
}: {
  value: KeyContacts;
  onChange: (v: KeyContacts) => void;
  title?: string;
}) {
  const set = (r: KeyRole, patch: Partial<KeyPerson>) =>
    onChange({ ...value, [r]: { ...value[r], ...patch } });
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      {KEY_ROLES.map((r) => (
        <div key={r} className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={`اسم ${KEY_LABEL[r]}`}
            value={value[r].name}
            onChange={(e) => set(r, { name: e.target.value })}
            maxLength={120}
          />
          <TextField
            label={`تليفون ${KEY_LABEL[r]}`}
            value={value[r].phone}
            onChange={(e) => set(r, { phone: e.target.value })}
            maxLength={40}
            inputMode="tel"
            dir="ltr"
            placeholder="01xxxxxxxxx"
          />
        </div>
      ))}
    </fieldset>
  );
}

/** the card on a customer / supplier / hotel page: the three people, and «تعديل» for whoever may */
export function KeyContactsCard({
  party = null,
  hotel = null,
  canEdit,
}: {
  party?: string | null;
  hotel?: string | null;
  canEdit: boolean;
}) {
  const q = useQuery(keyContactsQuery(party, hotel));
  const [open, setOpen] = useState(false);
  const k = q.data;
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-label="المسؤولين">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">المسؤولين</h3>
        {canEdit && (
          <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
            <Pencil className="size-4" /> تعديل
          </Button>
        )}
      </div>
      {q.error ? (
        <p className="text-sm text-bad">تعذر تحميل المسؤولين.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-3">
          {KEY_ROLES.map((r) => {
            const Icon = ICON[r];
            const p = k?.[r];
            return (
              <li key={r} className="flex items-start gap-2.5 rounded-lg border bg-muted/20 p-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs text-muted-foreground">{KEY_LABEL[r]}</span>
                  <span className="block truncate font-medium">
                    {q.isLoading ? "…" : p?.name || "—"}
                  </span>
                  {p?.phone ? (
                    <a
                      href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}
                      dir="ltr"
                      className="inline-flex items-center gap-1 text-sm text-primary tabular-nums hover:underline"
                    >
                      <Phone className="size-3.5" /> {p.phone}
                    </a>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {open && k ? (
        <KeyContactsDialog party={party} hotel={hotel} initial={k} onClose={() => setOpen(false)} />
      ) : null}
    </section>
  );
}

function KeyContactsDialog({
  party,
  hotel,
  initial,
  onClose,
}: {
  party: string | null;
  hotel: string | null;
  initial: KeyContacts;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [v, setV] = useState<KeyContacts>(initial);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const bad = keysProblem(v);
      if (bad) throw new Error(bad);
      return saveKeyContacts(party, allKeys(v), hotel);
    },
    onSuccess: (k) => {
      qc.setQueryData(keyContactsKey(party, hotel), k);
      void qc.invalidateQueries({ queryKey: ["md", "parties"] });
      toast.success("اتحفظ المسؤولين");
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="المسؤولين"
      description="الاسم والتليفون اختياري. لو مسحت الاتنين، الشخص بيتشال من هنا."
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <KeyContactsFields
        value={v}
        onChange={setV}
        title="المدير العام · مسؤول الحجوزات · المحاسب"
      />
      <FormError message={error} />
    </FormDialog>
  );
}
