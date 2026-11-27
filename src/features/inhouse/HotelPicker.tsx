// «الإقامة الحالية»: pick a hotel by typing its name (owner 2026-11-27: «search bar باسم الفندق … أي كان اسم
// الفندق حتى لو مش عليه حجز»). Every active hotel is offered, booked or not; Arabic-tolerant (أ/ا، ة/ه، ى/ي).
import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { fold } from "@/features/new-booking/hotel-search";

export type PickHotel = { id: string; name: string; city?: string };

/** Hotels whose name or city has every typed word (any order). */
export function searchHotels(hotels: readonly PickHotel[], q: string): PickHotel[] {
  const words = fold(q).split(" ").filter(Boolean);
  if (!words.length) return [...hotels];
  return hotels.filter((h) => {
    const hay = fold(`${h.name} ${h.city ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
}

export function HotelPicker({
  hotels,
  value,
  onChange,
  className,
}: {
  hotels: readonly PickHotel[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const picked = hotels.find((h) => h.id === value);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo(() => searchHotels(hotels, q), [hotels, q]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const choose = (id: string) => {
    onChange(id);
    setQ("");
    setOpen(false);
  };

  return (
    <div ref={box} className={cn("relative w-72 max-w-full", className)}>
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-label="ابحث باسم الفندق"
        className="h-9 w-full rounded-lg border bg-background ps-9 pe-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
        placeholder={picked ? picked.name : "كل الفنادق — اكتب اسم الفندق"}
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && list[0]) choose(list[0].id);
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="كل الفنادق"
          onClick={() => choose("")}
          className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted"
        >
          <X className="size-4" />
        </button>
      )}
      {open && (
        <ul
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border bg-popover p-1 text-sm shadow-lg"
        >
          <li>
            <button
              type="button"
              onClick={() => choose("")}
              className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start hover:bg-muted", !value && "font-semibold")}
            >
              <Building2 className="size-4 text-muted-foreground" />
              كل الفنادق
              {!value && <Check className="ms-auto size-4 text-primary" />}
            </button>
          </li>
          {list.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                onClick={() => choose(h.id)}
                className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start hover:bg-muted", h.id === value && "font-semibold")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{h.name}</span>
                  {h.city ? <span className="block text-xs text-muted-foreground">{h.city}</span> : null}
                </span>
                {h.id === value && <Check className="size-4 shrink-0 text-primary" />}
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="px-2.5 py-3 text-center text-muted-foreground">مفيش فندق بالاسم ده</li>}
        </ul>
      )}
    </div>
  );
}
