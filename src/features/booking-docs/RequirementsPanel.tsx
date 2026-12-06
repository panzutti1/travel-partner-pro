// «المطلوب من العميل لكل خدمة» on «موردو الخدمات»: one list per service kind (visas also per
// country). Supplier and hotel extras are edited on the supplier dialog / hotel page.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, FileCheck2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { requirementsQuery, type ReqKind } from "./api";
import { RequirementsEditor } from "./RequirementsEditor";

const KINDS: [ReqKind, string][] = [
  ["visa", "تأشيرات"],
  ["flight", "طيران"],
  ["umrah", "عمرة"],
  ["hajj", "حج"],
  ["hotel", "فنادق"],
  ["transport", "نقل"],
  ["daytrip", "رحلات اليوم"],
  ["other", "خدمات أخرى"],
];

export function RequirementsPanel({ canEdit }: { canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ReqKind>("visa");
  const [country, setCountry] = useState("");
  const all = useQuery(requirementsQuery);
  const countries = [
    ...new Set(
      (all.data ?? []).filter((r) => r.kind === "visa" && r.country).map((r) => r.country),
    ),
  ];
  return (
    <section className="mb-4 rounded-xl border bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-4 py-3 text-start"
        aria-expanded={open}
      >
        <FileCheck2 className="size-4 text-primary" />
        <span className="font-semibold">المطلوب من العميل لكل خدمة</span>
        <span className="text-xs text-muted-foreground">
          — بيظهر للموظف في ملف الحجز كـ checklist يرفع فيها المستندات
        </span>
        <ChevronDown className={cn("ms-auto size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-3 border-t p-4">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="نوع الخدمة">
            {KINDS.map(([k, l]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => {
                  setKind(k);
                  setCountry("");
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm",
                  kind === k
                    ? "border-primary bg-primary-solid text-primary-foreground"
                    : "hover:bg-muted",
                )}
              >
                {l}
              </button>
            ))}
          </div>
          {kind === "visa" && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">الدولة:</span>
              {["", ...countries].map((c) => (
                <button
                  key={c || "all"}
                  type="button"
                  onClick={() => setCountry(c)}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-xs",
                    country === c ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted",
                  )}
                >
                  {c || "كل الدول"}
                </button>
              ))}
              <Input
                aria-label="دولة تانية"
                placeholder="دولة تانية…"
                className="h-7 w-36 text-xs"
                value={countries.includes(country) ? "" : country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </div>
          )}
          <RequirementsEditor
            scope={{
              kind,
              ...(kind === "visa" && country.trim() ? { country: country.trim() } : {}),
            }}
            canEdit={canEdit}
            title={
              kind === "visa"
                ? country.trim()
                  ? `تأشيرة ${country.trim()} — زيادة على المطلوب لكل التأشيرات`
                  : "كل التأشيرات"
                : `كل ${KINDS.find(([k]) => k === kind)?.[1]}`
            }
          />
        </div>
      )}
    </section>
  );
}
