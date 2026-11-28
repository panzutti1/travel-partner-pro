// «العميل» in «إنشاء حجز» (owner's decision 2026-11-12): pick the kind first — «شركة / هيئة» or «فرد» —
// then search that kind. Not there? Register it on the spot with a name and a phone; a company's
// other data is completed later on «العملاء والموردون».
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Phone,
  Search,
  UserPlus,
  UserRound,
  X,
  Landmark,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError, useDebounced } from "@/features/master-data/components";
import { CustomerCreditHint } from "@/features/hotel-bookings/CustomerCredit";
import {
  createCustomer,
  findCustomers,
  type CompanyType,
  type CustomerKind,
  type FoundCustomer,
} from "./api";
import { COMPANY_TYPE_MISSING, CompanyTypePick } from "@/features/customers/CompanyTypePick";
import { CustomerExtraFields } from "@/features/customers/CustomerExtraFields";
import {
  EMPTY_EXTRA,
  extraCount,
  extraPayload,
  extraProblem,
  type CustomerExtra,
} from "@/features/customers/create";
import { digits, phoneOk, type CustomerState } from "./model";

export const KIND_LABEL: Record<CustomerKind, string> = {
  company: "شركة",
  authority: "هيئة",
  individual: "فرد",
};
/** the words of the search / add form for a company or an authority */
const ORG = {
  company: { one: "الشركة", new: "شركة جديدة", none: "مفيش شركة بالاسم ده." },
  authority: { one: "الهيئة", new: "هيئة جديدة", none: "مفيش هيئة بالاسم ده." },
} as const;

type Props = {
  kind: CustomerKind | null;
  onKind: (k: CustomerKind | null) => void;
  customer: CustomerState | null;
  /** typed name (company search / individual name) and phone, kept in the draft */
  name: string;
  onName: (v: string) => void;
  phone: string;
  onPhone: (v: string) => void;
  onPick: (c: FoundCustomer) => void;
  onClear: () => void;
  /** booking total, for the credit hint */
  amount: number;
};

export function CustomerSection(p: Props) {
  return (
    <section
      id="nb-customer"
      className="vx-card scroll-mt-24 rounded-2xl border border-primary/15 bg-card p-5 shadow-sm"
      aria-label="حجز تابع لـ"
    >
      <div className="mb-3 flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <UserRound className="size-4" />
        </span>
        <h2 className="font-semibold">حجز تابع لـ</h2>
        {p.kind && p.customer?.mode !== "existing" && (
          <button
            type="button"
            className="ms-auto text-xs text-primary hover:underline"
            onClick={() => p.onKind(null)}
          >
            غيّر النوع
          </button>
        )}
      </div>
      {p.customer?.mode === "existing" ? (
        <Picked {...p} customer={p.customer} />
      ) : !p.kind ? (
        <KindPick onKind={p.onKind} />
      ) : p.kind !== "individual" ? (
        <CompanyFind key={p.kind} {...p} org={p.kind} />
      ) : (
        <IndividualFind {...p} />
      )}
    </section>
  );
}

function KindPick({ onKind }: { onKind: (k: CustomerKind) => void }) {
  const opts: { k: CustomerKind; hint: string; Icon: typeof Building2 }[] = [
    { k: "company", hint: "شركة سياحة، أو شركة بتسفّر موظفيها", Icon: Building2 },
    { k: "authority", hint: "هيئة أو جهة حكومية، نقابة، جمعية، جامعة", Icon: Landmark },
    { k: "individual", hint: "شخص بيحجز لنفسه أو لعيلته", Icon: UserRound },
  ];
  return (
    <div role="radiogroup" aria-label="نوع العميل" className="grid gap-2 sm:grid-cols-3">
      {opts.map(({ k, hint, Icon }) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={false}
          onClick={() => onKind(k)}
          className="flex items-center gap-3 rounded-xl border bg-muted/20 p-4 text-start transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:bg-primary/5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold">عميل {KIND_LABEL[k]}</span>
            <span className="block text-xs text-muted-foreground">{hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function Picked({
  customer,
  onClear,
  amount,
  kind,
}: Props & { customer: Extract<CustomerState, { mode: "existing" }> }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 rounded-lg bg-primary/8 px-3 py-2">
        <CheckCircle2 className="size-5 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {customer.name}
            {kind && (
              <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
                {KIND_LABEL[kind]}
              </span>
            )}
          </p>
          {customer.phone && (
            <p dir="ltr" className="text-end text-xs text-muted-foreground rtl:text-start">
              {customer.phone}
            </p>
          )}
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          <X className="size-4" /> تغيير
        </Button>
      </div>
      <CustomerCreditHint party={customer.id} amount={amount} />
    </div>
  );
}

function Results({
  list,
  onPick,
}: {
  list: readonly FoundCustomer[];
  onPick: (c: FoundCustomer) => void;
}) {
  if (!list.length) return null;
  return (
    <ul className="divide-y overflow-hidden rounded-lg border">
      {list.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onPick(c)}
            className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-primary/8"
          >
            {c.is_individual ? (
              <UserRound className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <Building2 className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.name}</span>
              <span dir="ltr" className="block text-xs text-muted-foreground rtl:text-end">
                {c.code}
                {c.phone ? ` · ${c.phone}` : ""}
              </span>
            </span>
            <span className="text-xs text-primary">اختار</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function useAdd(kind: CustomerKind, onPick: (c: FoundCustomer) => void) {
  const [error, setError] = useState("");
  const m = useMutation({
    mutationFn: (v: {
      name: string;
      phone: string;
      extra: CustomerExtra;
      ctype?: CompanyType | null;
    }) => {
      if (kind === "company" && !v.ctype) throw new Error(COMPANY_TYPE_MISSING);
      const bad = extraProblem(kind, v.extra);
      if (bad) throw new Error(bad);
      return createCustomer(
        kind,
        v.name.trim(),
        v.phone.trim(),
        extraPayload(kind, v.extra),
        v.ctype,
      );
    },
    onSuccess: (c) => {
      setError("");
      onPick(c);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر تسجيل العميل"),
  });
  return { add: m, error, setError };
}

function PhoneInput({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        dir="ltr"
        inputMode="tel"
        maxLength={40}
        placeholder="01xxxxxxxxx"
        aria-label={label}
        className="h-10 pl-9 tabular-nums"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function CompanyFind({
  name,
  onName,
  phone,
  onPhone,
  onPick,
  org,
}: Props & { org: "company" | "authority" }) {
  const w = ORG[org];
  const q = useDebounced(name, 250).trim();
  const found = useQuery({
    queryKey: ["nb", "find", org, q],
    queryFn: () => findCustomers(org, q),
    enabled: q.length >= 2,
  });
  const [adding, setAdding] = useState(false);
  const [extra, setExtra] = useState<CustomerExtra>(EMPTY_EXTRA);
  const [ctype, setCtype] = useState<CompanyType | null>(null);
  const { add, error } = useAdd(org, onPick);
  const list = found.data ?? [];
  const searched = q.length >= 2 && Boolean(found.data);
  return (
    <div className="space-y-3">
      {!adding && (
        <label className="relative block">
          <span className="sr-only">اسم {w.one}</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={name}
            maxLength={200}
            onChange={(e) => onName(e.target.value)}
            placeholder={`ابحث باسم ${w.one} أو الكود`}
            className="h-10 pe-9"
          />
        </label>
      )}
      {!adding && <Results list={list} onPick={onPick} />}
      {found.isFetching && <p className="text-xs text-muted-foreground">بندوّر…</p>}

      {adding ? (
        <form
          className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate({ name, phone, extra, ctype });
          }}
        >
          <p className="flex items-center gap-2 text-sm font-medium">
            <Building2 className="size-4 text-primary" /> {w.new}
          </p>
          {org === "company" && <CompanyTypePick value={ctype} onChange={setCtype} compact />}
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
            <Input
              aria-label={`اسم ${w.one}`}
              placeholder={`اسم ${w.one}`}
              className="h-10"
              maxLength={200}
              value={name}
              onChange={(e) => onName(e.target.value)}
            />
            <PhoneInput value={phone} onChange={onPhone} label={`تليفون ${w.one}`} />
          </div>
          <MoreData kind={org} value={extra} onChange={setExtra} />
          <FormError message={error} />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={
                add.isPending ||
                name.trim().length < 2 ||
                !phoneOk(phone) ||
                (org === "company" && !ctype)
              }
            >
              {add.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              سجّل {w.one}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              رجوع للبحث
            </Button>
          </div>
        </form>
      ) : (
        (searched || q.length < 2) && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {searched && list.length === 0 && (
              <span className="text-muted-foreground">{w.none}</span>
            )}
            <Button
              type="button"
              size="sm"
              variant={searched && list.length === 0 ? "default" : "outline"}
              onClick={() => setAdding(true)}
            >
              <UserPlus className="size-4" /> أضف {w.new}
            </Button>
          </div>
        )
      )}
    </div>
  );
}

function IndividualFind({ name, onName, phone, onPhone, onPick }: Props) {
  const nameQ = useDebounced(name, 250).trim();
  const phoneQ = useDebounced(phone, 250).trim();
  // the phone finds a person best; the name helps when the phone isn't typed yet
  const q = phoneOk(phoneQ) ? digits(phoneQ) : nameQ;
  const found = useQuery({
    queryKey: ["nb", "find", "individual", q],
    queryFn: () => findCustomers("individual", q),
    enabled: q.length >= 2,
  });
  const { add, error } = useAdd("individual", onPick);
  const [extra, setExtra] = useState<CustomerExtra>(EMPTY_EXTRA);
  const list = found.data ?? [];
  const ready = name.trim().length >= 2 && phoneOk(phone);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) add.mutate({ name, phone, extra });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
        <Input
          autoFocus
          aria-label="اسم العميل"
          placeholder="اسم العميل"
          className="h-10"
          maxLength={200}
          value={name}
          onChange={(e) => onName(e.target.value)}
        />
        <PhoneInput value={phone} onChange={onPhone} label="تليفون العميل" />
      </div>
      <MoreData kind="individual" value={extra} onChange={setExtra} />
      {list.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">عملاء مسجلين قريبين من اللي كتبته:</p>
          <Results list={list} onPick={onPick} />
        </div>
      )}
      {found.isFetching && <p className="text-xs text-muted-foreground">بندوّر…</p>}
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!ready || add.isPending}>
          {add.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <UserPlus className="size-4" />
          )}
          {list.length ? "مش منهم — سجّله عميل جديد" : "سجّل العميل"}
        </Button>
        {!ready && <span className="text-xs text-muted-foreground">اكتب الاسم ورقم التليفون.</span>}
      </div>
    </form>
  );
}

export const kindOf = (c: { is_individual: boolean; kind?: CustomerKind }): CustomerKind =>
  c.is_individual ? "individual" : (c.kind ?? "company");

/** «بيانات زيادة»: the customer's optional data (numbers, e-mail, address, contact person…), closed by default. */
function MoreData({
  kind,
  value,
  onChange,
}: {
  kind: CustomerKind;
  value: CustomerExtra;
  onChange: (v: CustomerExtra) => void;
}) {
  const [open, setOpen] = useState(false);
  const n = extraCount(kind, value);
  return (
    <div className="rounded-lg border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm"
      >
        <span className="font-medium">
          بيانات زيادة{" "}
          <span className="text-xs font-normal text-muted-foreground">
            {kind === "individual"
              ? "(رقم تاني، إيميل، عنوان — اختياري)"
              : "(المسؤول، رقم تاني، إيميل، عنوان، الضريبي والسجل — اختياري)"}
          </span>
        </span>
        <span className="text-xs text-primary">{open ? "اقفل" : n ? `${n} متكتبين` : "افتح"}</span>
      </button>
      {open && (
        <div className="border-t p-3">
          <CustomerExtraFields kind={kind} value={value} onChange={onChange} />
        </div>
      )}
    </div>
  );
}
