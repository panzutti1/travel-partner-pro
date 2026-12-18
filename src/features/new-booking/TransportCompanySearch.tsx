// «إنشاء حجز» → نقل: the transport company by name, like an outside hotel (owner 2026-12-02: «ابحث عن مورد بالاسم
// لو مش موجود أضيفه كجديد ويضاف كمورد زي ما بعمل في الفنادق الخارجية»). A registered company is offered as he
// types and picked; any other name is a new company — its phone (required) and contact show, and it is registered
// as a transport supplier («كل الخطوط») when the booking is saved (`registerNewTransport`).
import { useMemo, useState } from "react";
import { BadgeCheck, Bus, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { exactHotel, hotelMatches, type PickHotel } from "./HotelNamePick";
import type { NewCompany } from "./model";

export type PickCompany = { party_id: string; name: string; phone?: string | null };

export function TransportCompanySearch({
  companies,
  supplierId,
  newCompany,
  onPick,
  onNew,
}: {
  companies: readonly PickCompany[];
  supplierId: string;
  newCompany: NewCompany | undefined;
  /** a registered company (drops a typed new one) */
  onPick: (id: string) => void;
  /** a name that isn't registered, or undefined to clear — either way no registered company stays picked */
  onNew: (c: NewCompany | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const list: PickHotel[] = useMemo(
    () => companies.map((c) => ({ id: c.party_id, name: c.name, city: "", address: "" })),
    [companies],
  );
  const picked = supplierId ? (companies.find((c) => c.party_id === supplierId) ?? null) : null;
  const value = picked ? picked.name : (newCompany?.name ?? "");
  const matches = useMemo(() => (picked ? [] : hotelMatches(list, value)), [list, value, picked]);
  const isNew = !picked && (newCompany?.name.trim().length ?? 0) > 0;
  const nc: NewCompany = newCompany ?? { name: "", phone: "", contact: "" };
  const phoneBad = isNew && nc.phone.replace(/\D/g, "").length < 7;
  const field =
    "h-10 rounded-2xl border-[var(--t-line)] bg-[var(--t-bg)] font-semibold text-[var(--t-text)] placeholder:text-[var(--t-muted)]";

  return (
    <div className="space-y-2">
      <label className="block">
        <span className="mb-1 block text-xs text-[var(--t-text2)]">
          اسم شركة النقل — متسجلة أو جديدة
        </span>
        <span className="relative block">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--t-text2)]" />
          <Input
            value={value}
            maxLength={200}
            placeholder="اكتب اسم الشركة"
            aria-autocomplete="list"
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => {
              const v = e.target.value;
              const ex = exactHotel(list, v);
              // one change at a time: each call rebuilds the line from the props
              if (ex) onPick(ex.id);
              else onNew(v.trim() ? { ...nc, name: v } : undefined);
              setOpen(true);
            }}
            className={cn(field, "ps-9", picked && "border-[var(--t-mint)] pe-9")}
          />
          {(picked || isNew) && (
            <button
              type="button"
              aria-label="امسح الشركة"
              className="absolute inset-y-0 end-2 my-auto text-[var(--t-text2)] hover:text-[var(--t-text)]"
              onClick={() => onNew(undefined)}
            >
              <X className="size-4" />
            </button>
          )}
          {open && matches.length > 0 && (
            <ul
              role="listbox"
              className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-2xl border border-[var(--t-line)] bg-[var(--t-surf)] p-1 shadow-lg"
            >
              {matches.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-start text-sm hover:bg-[var(--t-bg)]"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onPick(h.id);
                      setOpen(false);
                    }}
                  >
                    <Bus className="size-4 shrink-0 text-[var(--t-text2)]" />
                    <span className="truncate">{h.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </span>
      </label>

      {picked && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--t-mint)]">
          <BadgeCheck className="size-4" /> متسجلة عندنا — الحساب بيروح لحساب الشركة دي كمورد.
        </p>
      )}

      {isNew && (
        <div className="space-y-2 rounded-2xl border border-amber-400/40 bg-amber-400/5 p-3">
          <p className="flex items-start gap-1.5 text-xs">
            <Bus className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <span>
              <b>شركة نقل جديدة</b> — هتتسجل عندنا كمورد نقل أول ما تحجز (خط سيرها «كل الخطوط»).
              باقي بياناتها تكمّلها التعاقدات بعدين من صفحتها.
            </span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-[var(--t-text2)]">اسم المسؤول هناك</span>
              <Input
                value={nc.contact}
                maxLength={120}
                placeholder="مثلًا: أستاذ أحمد — الحجوزات"
                onChange={(e) => onNew({ ...nc, contact: e.target.value })}
                className={field}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[var(--t-text2)]">تليفون الشركة *</span>
              <Input
                dir="ltr"
                inputMode="tel"
                value={nc.phone}
                maxLength={40}
                onChange={(e) => onNew({ ...nc, phone: e.target.value })}
                className={cn(field, phoneBad && nc.phone && "border-red-500")}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
