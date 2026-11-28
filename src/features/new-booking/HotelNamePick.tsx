// An outside hotel bought direct (owner 2026-11-27: «مش لازم يكون فندق متسجل عندنا … يكتب اسمه والسيستم يسجله كمورد
// على طول … يظهر إنه يحط تليفون تواصل واسم … ويكمّل بياناته بعدين»): the agent types the hotel's name. A registered
// hotel is offered as he types and picked; any other name is a new hotel — a contact name and phone show, and it is
// registered as a supplier when the booking is saved (`registerNewHotels`).
import { useMemo, useState, type ReactNode } from "react";
import { BadgeCheck, Building2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fold } from "./hotel-search";

export type PickHotel = { id: string; name: string; city: string; address: string };

export type NamePatch = {
  hotelId?: string;
  hotelName?: string;
  city?: string;
  address?: string;
  contactName?: string;
  contactPhone?: string;
};

/** Registered hotels matching what is typed: names starting with it first (at most 8). */
export function hotelMatches(hotels: readonly PickHotel[], q: string, max = 8): PickHotel[] {
  const t = fold(q);
  if (!t) return [];
  const words = t.split(/\s+/).filter(Boolean);
  const hit = hotels.filter((h) => {
    const f = fold(`${h.name} ${h.city}`);
    return words.every((w) => f.includes(w));
  });
  return hit
    .sort((a, b) => Number(!fold(a.name).startsWith(t)) - Number(!fold(b.name).startsWith(t)))
    .slice(0, max);
}

/** The registered hotel with exactly this name, if any. */
export function exactHotel(hotels: readonly PickHotel[], name: string) {
  const t = fold(name);
  return t ? (hotels.find((h) => fold(h.name) === t) ?? null) : null;
}

export function HotelNamePick({
  hotels,
  hotelId,
  hotelName,
  contactName = "",
  contactPhone = "",
  loading = false,
  onChange,
  bare = false,
  icon,
  inputClassName,
  labelClassName,
}: {
  hotels: readonly PickHotel[];
  hotelId: string;
  hotelName: string;
  contactName?: string | undefined;
  contactPhone?: string | undefined;
  loading?: boolean;
  onChange: (p: NamePatch) => void;
  /** only the name field (the outside hotel card shows the new hotel's contact and the notes itself) */
  bare?: boolean;
  icon?: ReactNode;
  inputClassName?: string;
  labelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const picked = hotelId ? (hotels.find((h) => h.id === hotelId) ?? null) : null;
  const list = useMemo(
    () => (picked ? [] : hotelMatches(hotels, hotelName)),
    [hotels, hotelName, picked],
  );
  const isNew = !hotelId && hotelName.trim().length > 0;
  const phoneBad = isNew && contactPhone.replace(/\D/g, "").length < 7;

  const pick = (h: PickHotel) => {
    onChange({ hotelId: h.id, hotelName: h.name, city: h.city, address: h.address });
    setOpen(false);
  };

  return (
    <div className={bare ? "min-w-0" : "space-y-2 sm:col-span-2"}>
      <label className="block">
        <span className={labelClassName ?? "mb-1 block text-xs text-muted-foreground"}>
          اسم الفندق{bare && <b aria-hidden="true"> *</b>}
        </span>
        <div className="relative">
          {icon}
          <Input
            value={hotelName}
            maxLength={200}
            placeholder={loading ? "جارٍ تحميل الفنادق…" : "اكتب اسم الفندق — متسجل أو جديد"}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => {
              const v = e.target.value;
              const ex = exactHotel(hotels, v);
              onChange(
                ex
                  ? { hotelId: ex.id, hotelName: v, city: ex.city, address: ex.address }
                  : { hotelId: "", hotelName: v },
              );
              setOpen(true);
            }}
            className={cn(inputClassName, picked && "border-good/60 pe-9")}
            aria-autocomplete="list"
          />
          {picked && (
            <button
              type="button"
              className="absolute inset-y-0 end-2 my-auto text-muted-foreground hover:text-foreground"
              aria-label="امسح الفندق"
              onClick={() => onChange({ hotelId: "", hotelName: "" })}
            >
              <X className="size-4" />
            </button>
          )}
          {open && list.length > 0 && (
            <ul
              role="listbox"
              className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-lg border bg-popover p-1 shadow-lg"
            >
              {list.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(h)}
                  >
                    <span className="truncate">{h.name}</span>
                    {h.city && (
                      <span className="shrink-0 text-xs text-muted-foreground">{h.city}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </label>

      {!bare && picked && (
        <p className="flex items-center gap-1.5 text-xs text-good">
          <BadgeCheck className="size-4" /> متسجل عندنا{picked.city ? ` — ${picked.city}` : ""}.
          الحساب بيروح لحساب الفندق ده كمورد.
        </p>
      )}

      {!bare && isNew && (
        <div className="space-y-2 rounded-lg border border-warn/40 bg-warn/5 p-3">
          <p className="flex items-start gap-1.5 text-xs">
            <Building2 className="mt-0.5 size-4 shrink-0 text-warn" />
            <span>
              <b>فندق جديد</b> — هيتسجل عندنا كمورد أول ما تحجز، والحسابات وكشف الوصول هيمشوا عليه.
              باقي بياناته تكمّلها بعدين من صفحة الفندق.
            </span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">اسم المسؤول هناك</span>
              <Input
                value={contactName}
                maxLength={120}
                placeholder="مثلًا: أستاذ أحمد — الحجوزات"
                onChange={(e) => onChange({ contactName: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">تليفون التواصل *</span>
              <Input
                dir="ltr"
                inputMode="tel"
                value={contactPhone}
                maxLength={40}
                onChange={(e) => onChange({ contactPhone: e.target.value })}
                className={cn(phoneBad && contactPhone && "border-bad")}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/** A new hotel's contact (name optional, phone needed) — registered with the hotel when the booking is saved. */
export function NewHotelContact({
  contactName = "",
  contactPhone = "",
  onChange,
  inputClassName,
  labelClassName,
}: {
  contactName?: string | undefined;
  contactPhone?: string | undefined;
  onChange: (p: NamePatch) => void;
  inputClassName?: string;
  labelClassName?: string;
}) {
  const phoneBad = contactPhone.replace(/\D/g, "").length < 7;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className={labelClassName ?? "mb-1 block text-xs text-muted-foreground"}>
          اسم المسؤول هناك
        </span>
        <Input
          value={contactName}
          maxLength={120}
          placeholder="مثلًا: أستاذ أحمد — الحجوزات"
          className={inputClassName}
          onChange={(e) => onChange({ contactName: e.target.value })}
        />
      </label>
      <label className="block">
        <span className={labelClassName ?? "mb-1 block text-xs text-muted-foreground"}>
          تليفون التواصل <b aria-hidden="true">*</b>
        </span>
        <Input
          dir="ltr"
          inputMode="tel"
          value={contactPhone}
          maxLength={40}
          aria-invalid={phoneBad && contactPhone ? true : undefined}
          onChange={(e) => onChange({ contactPhone: e.target.value })}
          className={cn(inputClassName, phoneBad && contactPhone && "border-bad")}
        />
      </label>
    </div>
  );
}
