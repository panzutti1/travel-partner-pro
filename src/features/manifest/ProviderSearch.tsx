// «كشف الوصول» — the hotel / company filter as a plain search box (owner 2026-11-30: «بحث عادي … يكتب حرف أو
// اسم الفندق يظهر في البحث ويختاره … السرش باسم الفندق»): type any letters of the name, the matching hotels and
// companies drop down under the box, click one (or Enter on the first) to filter; × clears it. Matching ignores
// hamza / taa marbuta / alef maqsura and the word order.
import { useMemo, useRef, useState } from "react";
import { Building2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { providerMatches, type ProviderOption } from "./provider-search";

export function ProviderSearch({
  options,
  value,
  onChange,
  className,
}: {
  options: readonly ProviderOption[];
  value: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  const picked = options.find((o) => o.key === value) ?? null;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => providerMatches(options, text).slice(0, 50), [options, text]);
  const choose = (o: ProviderOption | null) => {
    onChange(o?.key ?? "");
    setText("");
    setOpen(false);
    setAt(0);
  };
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={box}
        role="combobox"
        aria-label="ابحث باسم الفندق أو الشركة"
        aria-expanded={open}
        aria-controls="manifest-provider-list"
        autoComplete="off"
        value={open ? text : (picked?.provider ?? "")}
        placeholder="ابحث باسم الفندق أو الشركة…"
        onFocus={() => {
          setText("");
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((i) => Math.min(i + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && open && shown.length > 0) {
            e.preventDefault();
            choose(shown[at] ?? shown[0] ?? null);
            box.current?.blur();
          } else if (e.key === "Escape") {
            setOpen(false);
            box.current?.blur();
          }
        }}
        className={cn("h-10 rounded-full bg-card ps-10 font-semibold", picked ? "pe-10" : "pe-4")}
      />
      {picked && !open && (
        <button
          type="button"
          aria-label="كل الفنادق والشركات"
          onClick={() => choose(null)}
          className="absolute end-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      )}
      {open && (
        <ul
          id="manifest-provider-list"
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-2xl border bg-popover p-1 text-sm shadow-lg"
        >
          <li>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(null)}
              className={cn(
                "w-full rounded-xl px-3 py-2 text-start hover:bg-muted",
                !value && "font-semibold text-primary",
              )}
            >
              كل الفنادق والشركات
            </button>
          </li>
          {shown.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">
              مفيش فندق أو شركة بالاسم ده في الفترة دي.
            </li>
          ) : (
            shown.map((o, i) => (
              <li key={o.key} role="option" aria-selected={o.key === value}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => choose(o)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start",
                    i === at ? "bg-muted" : "hover:bg-muted",
                    o.key === value && "font-semibold text-primary",
                  )}
                >
                  <Building2 className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{o.provider}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
