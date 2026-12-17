import { Building2 } from "lucide-react";
import { useEffect } from "react";
import { NativeSelect } from "@/components/app/ui";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import {
  collectionAmount,
  targetProblem,
  type CollectionOption,
  type CollectionTarget,
} from "./collection-targets";

export function CollectionPick({
  options,
  targets = [],
  amount,
  onChange,
}: {
  options: readonly CollectionOption[];
  targets?: readonly CollectionTarget[] | undefined;
  amount: number;
  onChange: (targets: CollectionTarget[]) => void;
}) {
  const { tr } = useI18n();
  const groups = [...new Map(options.map((o) => [o.supplier_key, o.supplier_name])).entries()];
  const picked =
    options.find((o) => o.key === targets[0]?.key)?.supplier_key ??
    (groups.length === 1 ? (groups[0]?.[0] ?? "") : "");
  const mine = options.filter((o) => o.supplier_key === picked);
  const select = (key: string) => {
    const rows = options.filter((o) => o.supplier_key === key);
    const first = rows[0];
    onChange(
      first
        ? [
            {
              key: first.key,
              amount: String(amount),
              ...(first.supplier_id ? { supplierId: first.supplier_id } : {}),
            },
          ]
        : [],
    );
  };
  const error = targetProblem(targets, amount, options);
  const only = options.length === 1 ? options[0] : undefined;
  useEffect(() => {
    if (only && targets.length === 0 && amount > 0)
      onChange([
        {
          key: only.key,
          amount: String(amount),
          ...(only.supplier_id ? { supplierId: only.supplier_id } : {}),
        },
      ]);
  }, [only?.key, only?.supplier_id, targets.length, amount]);
  return (
    <div className="col-span-full min-w-0 space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Building2 className="size-4 text-primary" />
        {tr("عند أنهي مورد؟", "Which supplier receives it?")}
      </label>
      <NativeSelect
        aria-label={tr("عند أنهي مورد؟", "Which supplier receives it?")}
        value={picked}
        onChange={(e) => select(e.target.value)}
      >
        <option value="">{tr("اختار المورد", "Choose supplier")}</option>
        {groups.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </NativeSelect>
      {mine.map((o) => {
        const t = targets.find((x) => x.key === o.key);
        return (
          <label
            key={o.key}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 text-xs"
          >
            <span className="min-w-0 break-words">
              {o.title}
              <span className="block text-muted-foreground">{o.period}</span>
            </span>
            <Input
              aria-label={`${tr("مبلغ", "Amount")} ${o.title} ${o.period}`}
              inputMode="decimal"
              dir="ltr"
              value={t?.amount ?? ""}
              placeholder="0"
              onChange={(e) => {
                const next = targets.filter((x) => x.key !== o.key);
                if (e.target.value !== "")
                  next.push({
                    key: o.key,
                    amount: e.target.value,
                    ...(o.supplier_id ? { supplierId: o.supplier_id } : {}),
                  });
                onChange(next);
              }}
            />
          </label>
        );
      })}
      <p className="text-xs tabular-nums text-muted-foreground">
        {tr("الموزع", "Allocated")}:{" "}
        {targets.reduce((n, t) => n + (collectionAmount(t.amount) || 0), 0)} / {amount}
      </p>
      {error && (
        <p className="text-xs text-warn">{tr(error, "Review the supplier and service amounts.")}</p>
      )}
    </div>
  );
}
