// «سياسة الأطفال» editor — the hotel page (one policy for the hotel) and an outside hotel line (what the
// company said). Rules: child order × age range [from, to) × pricing. «جرّب السياسة» prices a sample room.
import { useState } from "react";
import { Baby, FlaskConical, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import {
  CHILD_KIND_LABEL,
  childNoLabel,
  formPolicy,
  newRule,
  policyProblem,
  priceRoom,
  type ChildKind,
  type PolicyForm,
  type RuleForm,
} from "./child-policy";

const small = "h-8 text-sm";
const KINDS: ChildKind[] = ["free", "pct", "fixed", "full"];
const ORDERS = [1, 2, 3, 4, 5, 6, 0];

export function ChildPolicyEditor({
  f,
  onChange,
  showCost = true,
  showOrder = false,
  currency = "",
  compact = false,
}: {
  f: PolicyForm;
  onChange: (f: PolicyForm) => void;
  /** fixed amounts: show the cost column (people who may see costs) */
  showCost?: boolean;
  /** «مين الطفل الأول» (outside hotels; a contracted hotel keeps it on the hotel form) */
  showOrder?: boolean;
  currency?: string;
  compact?: boolean;
}) {
  const set = (p: Partial<PolicyForm>) => onChange({ ...f, ...p });
  const setRule = (i: number, p: Partial<RuleForm>) =>
    set({ rules: f.rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const problem = policyProblem(f, showCost);
  const nextNo = () => {
    const used = new Set(f.rules.map((r) => r.child_no));
    return [1, 2, 3, 4].find((n) => !used.has(n)) ?? 0;
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-36">
          <span className="mb-1 block text-xs text-muted-foreground">الطفل لحد سن (أقل من)</span>
          <Input
            aria-label="الطفل لحد سن"
            type="number"
            dir="ltr"
            min={1}
            max={18}
            step="0.5"
            className={small}
            value={f.max_age}
            onChange={(e) => set({ max_age: e.target.value })}
          />
        </label>
        {showOrder && (
          <label className="w-48">
            <span className="mb-1 block text-xs text-muted-foreground">مين «الطفل الأول»</span>
            <NativeSelect
              aria-label="مين الطفل الأول"
              value={f.order}
              onChange={(e) =>
                set({
                  order: e.target.value === "youngest_first" ? "youngest_first" : "oldest_first",
                })
              }
            >
              <option value="oldest_first">الأكبر سنًا</option>
              <option value="youngest_first">الأصغر سنًا</option>
            </NativeSelect>
          </label>
        )}
        <p className="pb-1.5 text-xs text-muted-foreground">
          أكبر من كده = فرد كبير. السن «من» داخل و«لحد» مش داخل (0 لـ 6 = لحد 5 سنين و11 شهر).
        </p>
      </div>

      {f.rules.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-center text-sm text-muted-foreground">
          مفيش قواعد — ضيف قاعدة لكل طفل (الأول، التاني…) ولكل سن.
        </p>
      ) : (
        <div className="space-y-2">
          {f.rules.map((r, i) => (
            <div
              key={r.key}
              className={cn(
                "grid gap-2 rounded-lg border p-2.5 sm:grid-cols-[9rem_10rem_minmax(0,1fr)_auto] sm:items-end",
                !r.active && "opacity-60",
              )}
            >
              <label>
                <span className="mb-1 block text-xs text-muted-foreground">الطفل</span>
                <NativeSelect
                  aria-label={`ترتيب الطفل ${i + 1}`}
                  value={String(r.child_no)}
                  onChange={(e) => setRule(i, { child_no: Number(e.target.value) })}
                >
                  {ORDERS.map((n) => (
                    <option key={n} value={n}>
                      {childNoLabel(n)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <div>
                <span className="mb-1 block text-xs text-muted-foreground">السن من — لأقل من</span>
                <div className="flex items-center gap-1">
                  <Input
                    aria-label={`السن من ${i + 1}`}
                    type="number"
                    dir="ltr"
                    min={0}
                    step="0.5"
                    className={cn(small, "tabular-nums")}
                    value={r.age_from}
                    onChange={(e) => setRule(i, { age_from: e.target.value })}
                  />
                  <span className="text-muted-foreground">—</span>
                  <Input
                    aria-label={`السن لحد ${i + 1}`}
                    type="number"
                    dir="ltr"
                    min={0}
                    step="0.5"
                    className={cn(small, "tabular-nums")}
                    value={r.age_to}
                    onChange={(e) => setRule(i, { age_to: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-40 flex-1">
                  <span className="mb-1 block text-xs text-muted-foreground">السعر</span>
                  <NativeSelect
                    aria-label={`طريقة السعر ${i + 1}`}
                    value={r.kind}
                    onChange={(e) => setRule(i, { kind: e.target.value as ChildKind })}
                  >
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {CHILD_KIND_LABEL[k]}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                {r.kind === "pct" && (
                  <label className="w-24">
                    <span className="mb-1 block text-xs text-muted-foreground">النسبة %</span>
                    <Input
                      aria-label={`النسبة ${i + 1}`}
                      type="number"
                      dir="ltr"
                      min={0}
                      max={100}
                      className={cn(small, "tabular-nums")}
                      value={r.pct}
                      onChange={(e) => setRule(i, { pct: e.target.value })}
                    />
                  </label>
                )}
                {r.kind === "fixed" && (
                  <>
                    {showCost && (
                      <label className="w-28">
                        <span className="mb-1 block text-xs text-muted-foreground">
                          التكلفة / ليلة
                        </span>
                        <Input
                          aria-label={`تكلفة الليلة ${i + 1}`}
                          type="number"
                          dir="ltr"
                          min={0}
                          className={cn(small, "tabular-nums")}
                          value={r.cost}
                          onChange={(e) => setRule(i, { cost: e.target.value })}
                        />
                      </label>
                    )}
                    <label className="w-28">
                      <span className="mb-1 block text-xs text-muted-foreground">البيع / ليلة</span>
                      <Input
                        aria-label={`بيع الليلة ${i + 1}`}
                        type="number"
                        dir="ltr"
                        min={0}
                        className={cn(small, "tabular-nums")}
                        value={r.sell}
                        onChange={(e) => setRule(i, { sell: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1 sm:pb-0.5">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={r.active}
                    onChange={(e) => setRule(i, { active: e.target.checked })}
                  />
                  شغّالة
                </label>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-bad"
                  aria-label={`شيل القاعدة ${i + 1}`}
                  onClick={() => set({ rules: f.rules.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={f.rules.length >= 40}
          onClick={() => set({ rules: [...f.rules, newRule(nextNo())] })}
        >
          <Plus className="size-4" /> قاعدة
        </Button>
        {problem && <p className="text-xs font-medium text-bad">{problem}</p>}
      </div>

      {!compact && f.rules.length > 0 && !problem && <PolicyTester f={f} currency={currency} />}
    </div>
  );
}

/** «جرّب السياسة»: a room price + the children's ages → the rule and price of each child. */
function PolicyTester({ f, currency }: { f: PolicyForm; currency: string }) {
  const [room, setRoom] = useState("1000");
  const [ages, setAges] = useState("4, 8");
  const [nights, setNights] = useState("3");
  const p = formPolicy(f);
  const list = ages
    .split(/[,،\s]+/)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x) && x >= 0)
    .slice(0, 8);
  const price = Number(room) || 0;
  const n = Math.max(1, Math.trunc(Number(nights) || 1));
  const rows = p ? priceRoom(p, list, price) : [];
  const perNight = rows.reduce((s, r) => s + (r.nightly ?? 0), 0);
  const bad = rows.some((r) => r.match.status !== "ok");
  return (
    <div className="space-y-2 rounded-xl border border-dashed bg-muted/30 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <FlaskConical className="size-4 text-primary" /> جرّب السياسة
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-32">
          <span className="mb-1 block text-xs text-muted-foreground">سعر الغرفة / ليلة</span>
          <Input
            aria-label="سعر الغرفة للتجربة"
            type="number"
            dir="ltr"
            className={small}
            value={room}
            onChange={(e) => setRoom(e.target.value)}
          />
        </label>
        <label className="w-40">
          <span className="mb-1 block text-xs text-muted-foreground">سن الأطفال (بفاصلة)</span>
          <Input
            aria-label="سن الأطفال للتجربة"
            dir="ltr"
            className={small}
            value={ages}
            onChange={(e) => setAges(e.target.value)}
          />
        </label>
        <label className="w-20">
          <span className="mb-1 block text-xs text-muted-foreground">ليالي</span>
          <Input
            aria-label="عدد الليالي للتجربة"
            type="number"
            dir="ltr"
            min={1}
            className={small}
            value={nights}
            onChange={(e) => setNights(e.target.value)}
          />
        </label>
      </div>
      {rows.length > 0 && (
        <ul className="space-y-1 text-sm">
          {rows.map((r) => (
            <li key={`${r.child_no}-${r.age}`} className="flex flex-wrap items-center gap-x-2">
              <Baby className="size-3.5 text-muted-foreground" />
              <span>
                {childNoLabel(r.child_no)} ({r.age} سنين):
              </span>
              {r.match.status === "ok" ? (
                <>
                  <b className="tabular-nums">
                    {r.nightly === 0 ? "مجانًا" : `${formatMoney(r.nightly ?? 0, currency)} / ليلة`}
                  </b>
                  <span className="text-xs text-muted-foreground">— {r.match.label}</span>
                </>
              ) : (
                <span className="text-bad">{r.match.why}</span>
              )}
            </li>
          ))}
          {!bad && (
            <li className="border-t pt-1 font-medium tabular-nums">
              الأطفال: {formatMoney(perNight, currency)} / ليلة —{" "}
              {formatMoney(perNight * n, currency)} لـ {n} ليالي
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
