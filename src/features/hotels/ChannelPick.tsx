// «مباشر / وسيط»: how we buy a hotel. Direct = from the hotel itself (its own supplier account);
// intermediary = through a company that holds the hotel (the company's account). Used when a hotel is
// registered, in «إضافة مورد», and for an outside hotel in «إنشاء حجز».
import { Building2, Handshake } from "lucide-react";
import { cn } from "@/lib/utils";

export type Channel = "direct" | "intermediary";

const OPTIONS: { key: Channel; label: string; hint: string; Icon: typeof Building2 }[] = [
  {
    key: "direct",
    label: "مباشر مع الفندق",
    hint: "بنتعامل مع الفندق نفسه — الحساب على الفندق",
    Icon: Building2,
  },
  {
    key: "intermediary",
    label: "عن طريق وسيط",
    hint: "شركة ماسكة الفندق — الحساب على الشركة",
    Icon: Handshake,
  },
];

export function ChannelPick({
  value,
  onChange,
  label = "بنتعامل إزاي؟",
  className,
}: {
  value: Channel;
  onChange: (v: Channel) => void;
  label?: string;
  className?: string;
}) {
  return (
    <fieldset className={cn("space-y-1.5", className)}>
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-2">
        {OPTIONS.map(({ key, label: l, hint, Icon }) => {
          const on = value === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(key)}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 text-start transition-colors",
                on ? "border-primary bg-primary/8 ring-1 ring-primary/40" : "hover:bg-muted/50",
              )}
            >
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-lg",
                  on
                    ? "bg-primary-solid text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{l}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
