// Where we transfer money to a supplier: bank accounts, InstaPay, wallets. Used on the hotel page
// (the hotel's own supplier account) and as a read-only reminder in the supplier payment voucher.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Landmark, Pencil, Plus, Star } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  PAYOUT_KINDS,
  currenciesQuery,
  payoutAccountsQuery,
  payoutSummary,
  savePayoutAccount,
  type PayoutAccount,
  type PayoutInput,
  type PayoutKind,
} from "@/features/master-data/api";
import { CheckField, FormError, TextAreaField } from "@/features/master-data/components";
import { Badge } from "@/features/operations/components";

const copy = (text: string) =>
  void navigator.clipboard
    ?.writeText(text)
    .then(() => toast.success("تم النسخ"))
    .catch(() => undefined);

function Detail({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-1">
      <dt className="text-muted-foreground">{label}:</dt>
      <dd className="font-medium" dir={ltr ? "ltr" : undefined}>
        {value}
      </dd>
      <button
        type="button"
        aria-label={`نسخ ${label}`}
        className="text-muted-foreground hover:text-foreground"
        onClick={() => copy(value)}
      >
        <Copy className="size-3.5" />
      </button>
    </div>
  );
}

/** Full list with add / edit. `partyId` null = the supplier account does not exist yet;
 *  `ensureParty` creates it on the first save. */
export function PayoutAccountsPanel({
  partyId,
  ensureParty,
  defaultCurrency = "EGP",
}: {
  partyId: string | null;
  ensureParty?: () => Promise<string>;
  defaultCurrency?: string;
}) {
  const { allows } = useAuth();
  const canEdit = allows("suppliers.edit") || allows("hotels.manage");
  const list = useQuery({ ...payoutAccountsQuery(partyId ?? ""), enabled: Boolean(partyId) });
  const [editing, setEditing] = useState<{ row?: PayoutAccount } | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const rows = (list.data ?? []).filter((a) => showInactive || a.is_active);
  const inactive = (list.data ?? []).filter((a) => !a.is_active).length;
  return (
    <div className="space-y-3">
      {partyId && list.error ? (
        <ErrorBox error={list.error} />
      ) : partyId && !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          لا توجد حسابات تحويل مسجلة. أضف الحسابات اللي بنحوّل عليها للفندق (بنك، إنستاباي، محفظة).
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((a) => (
            <li
              key={a.id}
              className={`rounded-md border p-3 text-sm ${a.is_active ? "" : "opacity-60"} ${a.is_default ? "border-primary/50" : ""}`}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Landmark className="size-4 text-muted-foreground" />
                  {a.label || PAYOUT_KINDS[a.kind as PayoutKind]}
                  <span className="text-xs font-normal text-muted-foreground">({a.currency})</span>
                </p>
                <div className="flex items-center gap-1">
                  {a.is_default && <Badge status="confirmed" label="الافتراضي" />}
                  {!a.is_active && <Badge status="archived" label="موقوف" />}
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="تعديل"
                      onClick={() => setEditing({ row: a })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  )}
                </div>
              </div>
              <dl className="space-y-1">
                <Detail label="اسم صاحب الحساب" value={a.holder_name} />
                <Detail label="البنك" value={a.bank_name} />
                <Detail label="الفرع" value={a.branch} />
                <Detail label="رقم الحساب" value={a.account_number} ltr />
                <Detail label="IBAN" value={a.iban} ltr />
                <Detail label="SWIFT" value={a.swift} ltr />
                <Detail
                  label={a.kind === "wallet" ? "رقم المحفظة" : "رقم الهاتف"}
                  value={a.wallet_number}
                  ltr
                />
                <Detail label="عنوان إنستاباي" value={a.instapay_address} ltr />
              </dl>
              {a.notes && <p className="mt-2 text-xs text-muted-foreground">{a.notes}</p>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing({})}>
            <Plus className="size-4" />
            إضافة حساب تحويل
          </Button>
        )}
        {inactive > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowInactive(!showInactive)}
          >
            {showInactive ? "إخفاء الموقوفة" : `عرض الموقوفة (${inactive})`}
          </Button>
        )}
      </div>
      {editing && (
        <PayoutDialog
          partyId={partyId}
          {...(ensureParty ? { ensureParty } : {})}
          row={editing.row}
          defaultCurrency={defaultCurrency}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

const BLANK: PayoutInput = {
  kind: "bank",
  label: "",
  holder_name: "",
  bank_name: "",
  branch: "",
  account_number: "",
  iban: "",
  swift: "",
  wallet_number: "",
  instapay_address: "",
  currency: "EGP",
  is_default: false,
  is_active: true,
  notes: "",
};

function PayoutDialog({
  partyId,
  ensureParty,
  row,
  defaultCurrency,
  onClose,
}: {
  partyId: string | null;
  ensureParty?: () => Promise<string>;
  row: PayoutAccount | undefined;
  defaultCurrency: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const currencies = useQuery(currenciesQuery);
  const [f, setF] = useState<PayoutInput>(() =>
    row
      ? {
          kind: row.kind as PayoutKind,
          label: row.label,
          holder_name: row.holder_name,
          bank_name: row.bank_name,
          branch: row.branch,
          account_number: row.account_number,
          iban: row.iban,
          swift: row.swift,
          wallet_number: row.wallet_number,
          instapay_address: row.instapay_address,
          currency: row.currency,
          is_default: row.is_default,
          is_active: row.is_active,
          notes: row.notes,
        }
      : { ...BLANK, currency: defaultCurrency, is_default: true },
  );
  const [error, setError] = useState("");
  const set = <K extends keyof PayoutInput>(k: K, v: PayoutInput[K]) =>
    setF((s) => ({ ...s, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const v: PayoutInput = {
        ...f,
        label: f.label.trim(),
        holder_name: f.holder_name.trim(),
        bank_name: f.bank_name.trim(),
        branch: f.branch.trim(),
        account_number: f.account_number.trim(),
        iban: f.iban.replace(/\s+/g, "").toUpperCase(),
        swift: f.swift.trim().toUpperCase(),
        wallet_number: f.wallet_number.trim(),
        instapay_address: f.instapay_address.trim(),
        notes: f.notes.trim(),
      };
      if (!v.holder_name) throw new Error("اكتب اسم صاحب الحساب");
      if (v.kind === "bank" && (!v.bank_name || (!v.account_number && !v.iban)))
        throw new Error("الحساب البنكي يحتاج اسم البنك ورقم الحساب أو الـ IBAN");
      if (v.kind === "wallet" && !v.wallet_number) throw new Error("اكتب رقم المحفظة");
      if (v.kind === "instapay" && !v.instapay_address && !v.wallet_number)
        throw new Error("اكتب عنوان إنستاباي أو رقم الهاتف المربوط");
      if (v.iban && !/^[A-Z]{2}[0-9A-Z]{10,32}$/.test(v.iban))
        throw new Error("الـ IBAN غير صحيح (يبدأ بحرفين مثل EG ثم أرقام)");
      const id = partyId ?? (ensureParty ? await ensureParty() : null);
      if (!id) throw new Error("لا يوجد حساب مورد لهذا الفندق");
      await savePayoutAccount(id, v, row?.id);
      return id;
    },
    onSuccess: (id) => {
      toast.success("تم حفظ حساب التحويل");
      void qc.invalidateQueries({ queryKey: ["md", "payout-accounts", id] });
      void qc.invalidateQueries({ queryKey: ["md", "accommodations"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const isBank = f.kind === "bank";
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={row ? "تعديل حساب تحويل" : "إضافة حساب تحويل"}
      description="أي تعديل في بيانات الحساب يتسجل في سجل التدقيق بالقيمة القديمة والجديدة."
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="نوع الحساب"
          value={f.kind}
          onChange={(e) => set("kind", e.target.value as PayoutKind)}
        >
          {Object.entries(PAYOUT_KINDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => set("currency", e.target.value)}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === f.currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
        <TextField
          label="اسم مختصر (اختياري)"
          value={f.label}
          onChange={(e) => set("label", e.target.value)}
          maxLength={80}
          placeholder="مثلًا: حساب الحجوزات"
        />
        <TextField
          className="sm:col-span-3"
          label="اسم صاحب الحساب (كما في البنك)"
          value={f.holder_name}
          onChange={(e) => set("holder_name", e.target.value)}
          maxLength={200}
          required
        />
        {(isBank || f.kind === "wallet") && (
          <TextField
            label={isBank ? "اسم البنك" : "شركة المحفظة"}
            value={f.bank_name}
            onChange={(e) => set("bank_name", e.target.value)}
            maxLength={120}
            placeholder={isBank ? "البنك الأهلي المصري" : "فودافون كاش"}
            required={isBank}
          />
        )}
        {isBank && (
          <>
            <TextField
              label="الفرع"
              value={f.branch}
              onChange={(e) => set("branch", e.target.value)}
              maxLength={120}
            />
            <TextField
              label="رقم الحساب"
              dir="ltr"
              value={f.account_number}
              onChange={(e) => set("account_number", e.target.value)}
              maxLength={60}
            />
            <TextField
              className="sm:col-span-2"
              label="IBAN"
              dir="ltr"
              value={f.iban}
              onChange={(e) => set("iban", e.target.value)}
              maxLength={40}
              placeholder="EG.."
            />
            <TextField
              label="SWIFT"
              dir="ltr"
              value={f.swift}
              onChange={(e) => set("swift", e.target.value)}
              maxLength={20}
            />
          </>
        )}
        {(f.kind === "wallet" || f.kind === "instapay") && (
          <TextField
            label={f.kind === "wallet" ? "رقم المحفظة" : "رقم الهاتف المربوط (اختياري)"}
            dir="ltr"
            type="tel"
            value={f.wallet_number}
            onChange={(e) => set("wallet_number", e.target.value)}
            maxLength={40}
          />
        )}
        {f.kind === "instapay" && (
          <TextField
            label="عنوان إنستاباي (IPA)"
            dir="ltr"
            value={f.instapay_address}
            onChange={(e) => set("instapay_address", e.target.value)}
            maxLength={120}
            placeholder="name@instapay"
          />
        )}
        {f.kind === "other" && (
          <TextField
            label="الرقم / المرجع"
            dir="ltr"
            value={f.account_number}
            onChange={(e) => set("account_number", e.target.value)}
            maxLength={60}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-6">
        <CheckField
          label="الحساب الافتراضي لهذه العملة"
          checked={f.is_default}
          onChange={(v) => set("is_default", v)}
          disabled={!f.is_active}
        />
        {row && (
          <CheckField
            label="نشط"
            hint="أوقفه بدل الحذف لو الفندق غيّر الحساب"
            checked={f.is_active}
            onChange={(v) => setF((s) => ({ ...s, is_active: v, is_default: v && s.is_default }))}
          />
        )}
      </div>
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

/** Compact read-only list for the payment voucher: where to send this supplier's money. */
export function PayoutAccountsHint({ partyId, currency }: { partyId: string; currency: string }) {
  const list = useQuery(payoutAccountsQuery(partyId));
  const rows = (list.data ?? []).filter((a) => a.is_active);
  if (!list.data) return null;
  if (rows.length === 0)
    return <p className="text-xs text-muted-foreground">لا توجد حسابات تحويل مسجلة لهذا المورد.</p>;
  const sorted = [...rows].sort(
    (a, b) =>
      Number(b.currency === currency) - Number(a.currency === currency) ||
      Number(b.is_default) - Number(a.is_default),
  );
  return (
    <div className="rounded-md border bg-muted/30 p-2 text-xs">
      <p className="mb-1 font-medium">حسابات التحويل للمورد:</p>
      <ul className="space-y-1">
        {sorted.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-1">
            {a.is_default && <Star className="size-3 fill-current text-[oklch(0.6_0.13_80)]" />}
            <span className="font-medium">{a.holder_name}</span>
            <span className="text-muted-foreground">({a.currency})</span>
            <span dir="auto">— {payoutSummary(a)}</span>
            <button
              type="button"
              aria-label="نسخ"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => copy(`${a.holder_name}\n${payoutSummary(a)}`)}
            >
              <Copy className="size-3" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
