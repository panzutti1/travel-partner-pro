// «إضافات وخصومات» on a booking line (a hotel, contracted or outside, or any other service): extras the
// supplier gives that we don't list (name, what it costs us, what we sell it for), a discount we give the
// customer and a discount the supplier gives us. They go into the booking line, so both statements and
// the books follow.
import { useState } from "react";
import { BadgePercent, ChevronDown, Gift, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { addonsTotals, emptyAddons, nextKey, type Addons } from "./model";

export function AddonsBox({
  value,
  onChange,
  currency,
  who = "الفندق",
}: {
  value: Addons | undefined;
  onChange: (a: Addons) => void;
  currency: string;
  /** the supplier's word in the labels: «الفندق» (default) or «المورد» for any other service */
  who?: string;
}) {
  const a = value ?? emptyAddons();
  const t = addonsTotals(a);
  const [open, setOpen] = useState(t.any);
  const set = (p: Partial<Addons>) => onChange({ ...a, ...p });
  const setExtra = (k: number, p: Partial<Addons["extras"][number]>) =>
    set({ extras: a.extras.map((e) => (e.key === k ? { ...e, ...p } : e)) });
  const money = (n: number) => formatMoney(n, currency);
  const summary = [
    t.count ? `${t.count} ${t.count === 1 ? "إضافة" : "إضافات"}` : "",
    t.customerDiscount ? `خصم للعميل ${money(t.customerDiscount)}` : "",
    t.supplierDiscount ? `خصم من ${who} ${money(t.supplierDiscount)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className="rounded-xl border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-start"
      >
        <Gift className="size-4 text-primary" />
        <span className="font-medium">إضافات وخصومات</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {summary || `خدمة زيادة مش مسجلة، أو خصم للعميل أو من ${who}`}
        </span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-4 border-t p-3">
          <div className="space-y-2">
            <p className="text-sm font-medium">الإضافات</p>
            {a.extras.length === 0 && (
              <p className="text-xs text-muted-foreground">
                مثلًا: عشاء رأس السنة، ترانسفير من المطار، سرير زيادة، Late check-out.
              </p>
            )}
            {a.extras.map((e) => (
              <div
                key={e.key}
                className="grid items-end gap-2 rounded-lg bg-muted/30 p-2 sm:grid-cols-[1.6fr_1fr_1fr_auto]"
              >
                <TextField
                  label="الإضافة"
                  placeholder="اسم الخدمة"
                  maxLength={120}
                  value={e.name}
                  onChange={(ev) => setExtra(e.key, { name: ev.target.value })}
                />
                <TextField
                  label={`التكلفة علينا (${currency})`}
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  value={e.cost}
                  onChange={(ev) => setExtra(e.key, { cost: ev.target.value })}
                />
                <TextField
                  label={`سعر البيع للعميل (${currency})`}
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  value={e.sell}
                  onChange={(ev) => setExtra(e.key, { sell: ev.target.value })}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="mb-0.5 size-9 text-muted-foreground"
                  aria-label="شيل الإضافة"
                  onClick={() => set({ extras: a.extras.filter((x) => x.key !== e.key) })}
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                set({ extras: [...a.extras, { key: nextKey(), name: "", cost: "", sell: "" }] })
              }
            >
              <Plus className="size-4" /> ضيف إضافة
            </Button>
          </div>

          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <BadgePercent className="size-4" /> الخصومات
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={`خصم للعميل (${currency})`}
                type="number"
                dir="ltr"
                min={0}
                step="0.01"
                value={a.customerDiscount}
                onChange={(ev) => set({ customerDiscount: ev.target.value })}
                hint="بيقل من اللي على العميل — بيظهر في فاتورته وكشف حسابه"
              />
              <TextField
                label={`خصم من ${who} لينا (${currency})`}
                type="number"
                dir="ltr"
                min={0}
                step="0.01"
                value={a.supplierDiscount}
                onChange={(ev) => set({ supplierDiscount: ev.target.value })}
                hint="بيقل من اللي علينا للفندق بس — سعر العميل زي ما هو"
              />
              {t.customerDiscount > 0 && (
                <TextField
                  label="سبب خصم العميل"
                  maxLength={300}
                  placeholder="مثلًا: عميل دايم، عرض الموسم"
                  value={a.customerDiscountReason ?? ""}
                  onChange={(ev) => set({ customerDiscountReason: ev.target.value })}
                  className="sm:col-start-1"
                />
              )}
              {t.supplierDiscount > 0 && (
                <TextField
                  label={`سبب خصم ${who}`}
                  maxLength={300}
                  placeholder="مثلًا: عرض من الفندق، تعويض"
                  value={a.supplierDiscountReason ?? ""}
                  onChange={(ev) => set({ supplierDiscountReason: ev.target.value })}
                  className="sm:col-start-2"
                />
              )}
            </div>
          </div>

          {t.any && (
            <dl className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="rounded-md bg-muted/60 px-2 py-1.5">
                <dt className="text-muted-foreground">على العميل</dt>
                <dd className={cn("font-semibold tabular-nums", t.sellDelta < 0 && "text-good")}>
                  {t.sellDelta >= 0 ? "+" : "−"}
                  {money(Math.abs(t.sellDelta))}
                </dd>
              </div>
              <div className="rounded-md bg-muted/60 px-2 py-1.5">
                <dt className="text-muted-foreground">علينا لـ{who}</dt>
                <dd className={cn("font-semibold tabular-nums", t.costDelta < 0 && "text-good")}>
                  {t.costDelta >= 0 ? "+" : "−"}
                  {money(Math.abs(t.costDelta))}
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
