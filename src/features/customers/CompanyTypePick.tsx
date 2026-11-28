// «نوع الشركة» (owner 2026-11-28, decision P4): a company stays «شركة» and gets its type underneath —
// «شركة سياحة» (B2B) or «شركة لموظفيها». Needed for every new company.
import { Briefcase, Plane } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  COMPANY_TYPE_HINT,
  COMPANY_TYPE_LABEL,
  type CompanyType,
} from "@/features/new-booking/api";

const TYPES: { t: CompanyType; Icon: typeof Plane }[] = [
  { t: "travel_agency", Icon: Plane },
  { t: "staff_travel", Icon: Briefcase },
];

export function CompanyTypePick({
  value,
  onChange,
  compact,
}: {
  value: CompanyType | null;
  onChange: (t: CompanyType) => void;
  compact?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">
        نوع الشركة <span className="text-destructive">*</span>
      </p>
      <div role="radiogroup" aria-label="نوع الشركة" className="grid gap-2 sm:grid-cols-2">
        {TYPES.map(({ t, Icon }) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={value === t}
            onClick={() => onChange(t)}
            className={cn(
              "flex items-center gap-3 rounded-xl border text-start transition-colors",
              compact ? "p-2" : "p-3",
              value === t
                ? "border-primary bg-primary/8 ring-1 ring-primary"
                : "hover:border-primary/50",
            )}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{COMPANY_TYPE_LABEL[t]}</span>
              <span className="block text-xs text-muted-foreground">{COMPANY_TYPE_HINT[t]}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export const COMPANY_TYPE_MISSING = "اختار نوع الشركة: شركة سياحة ولا شركة لموظفيها";
