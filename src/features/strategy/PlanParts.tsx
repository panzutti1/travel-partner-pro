// «الأهداف والتوزيع»: the split editor and its pickers (moved out of PlanPage.tsx for the wizard, 2026-11-30;
// behaviour unchanged). Used by step 3 «التوزيع» for employees / customer types / customers.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { partySearchQuery } from "@/features/master-data/api";
import { staffQuery } from "@/features/payments/api";
import { SEGMENT_LABEL, SERVICE_LABEL } from "./model";
import {
  DIM_LABEL,
  METRIC,
  SEGMENT_REFS,
  SERVICE_REFS,
  fmtTarget,
  monthName,
  readNum,
  refLabel,
  sumMonths,
  type Allocation,
  type Objective,
  type PlanDim,
} from "./plan";

/** One split (employees / customer types / customers / services): who, his share, then the months in detail. */
export function DimPanel({
  dim,
  o,
  months,
  editable,
  onChange,
}: {
  dim: PlanDim;
  o: Objective;
  months: string[];
  editable: boolean;
  onChange: (o: Objective) => void;
}) {
  const isSum = METRIC[o.metric].kind === "sum";
  const rows = o.allocations.map((a, k) => ({ a, k })).filter((x) => x.a.dim === dim);
  const taken = new Set(rows.map((x) => x.a.ref));
  const company = sumMonths(o.months);
  const [pct, setPct] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      rows.map(({ a, k }) => [
        k,
        company > 0 && sumMonths(a.months) > 0
          ? String(Math.round((10000 * sumMonths(a.months)) / company) / 100)
          : "",
      ]),
    ),
  );
  const [open, setOpen] = useState(false);
  const pctSum =
    Math.round(rows.reduce((s, { k }) => s + (readNum(pct[k] ?? "") || 0), 0) * 100) / 100;
  const setAlloc = (k: number, a: Allocation) =>
    onChange({ ...o, allocations: o.allocations.map((x, j) => (j === k ? a : x)) });
  const gapOf = (m: string) =>
    Math.round((rows.reduce((x, r) => x + (r.a.months[m] ?? 0), 0) - (o.months[m] ?? 0)) * 100) /
    100;
  const bad = isSum && rows.length > 0 ? months.filter((m) => gapOf(m) !== 0).length : 0;

  // every month = the company's month × his share; the last line takes the rounding so the sum is exact
  const applyShares = () => {
    if (Math.abs(pctSum - 100) >= 0.01) {
      toast.error(`مجموع النسب ${pctSum}% ولازم يكون 100%`);
      return;
    }
    const next = o.allocations.map((a) => ({ ...a, months: { ...a.months } }));
    for (const m of months) {
      const c = o.months[m] ?? 0;
      let given = 0;
      rows.forEach(({ k }, i) => {
        const v =
          i === rows.length - 1
            ? Math.round((c - given) * 100) / 100
            : Math.round(c * (readNum(pct[k] ?? "") || 0)) / 100;
        given += v;
        next[k]!.months[m] = v;
      });
    }
    onChange({ ...o, allocations: next });
    toast.success("اتوزّع على كل الشهور — تقدر تعدّل أي شهر من «تفاصيل الشهور»");
  };
  const equalShares = () => {
    if (!rows.length) return;
    const each = Math.floor(10000 / rows.length) / 100;
    setPct(
      Object.fromEntries(
        rows.map(({ k }, i) => [
          k,
          String(
            i === rows.length - 1 ? Math.round((100 - each * (rows.length - 1)) * 100) / 100 : each,
          ),
        ]),
      ),
    );
  };
  const sameAsCompany = () =>
    onChange({
      ...o,
      allocations: o.allocations.map((a) =>
        a.dim === dim ? { ...a, months: { ...o.months } } : a,
      ),
    });

  return (
    <div className="vxe-sub min-w-0 space-y-3 rounded-xl p-4">
      <ul className="space-y-2">
        {rows.map(({ a, k }) => (
          <li
            key={k}
            className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--e-card)] p-2"
          >
            <RefPick
              dim={dim}
              value={a}
              disabled={!editable}
              taken={taken}
              onPick={(ref, label) => setAlloc(k, { ...a, ref, label })}
            />
            {isSum ? (
              <label className="flex items-center gap-1 text-xs text-[var(--e-tx2)]">
                نسبته
                <input
                  className="vxe-field vxe-num h-9 w-20 px-2"
                  inputMode="decimal"
                  disabled={!editable}
                  value={pct[k] ?? ""}
                  onChange={(e) => setPct((p) => ({ ...p, [k]: e.target.value }))}
                />
                %
              </label>
            ) : null}
            <span className="text-xs text-[var(--e-muted)]">
              {isSum ? "هدفه في الفترة " : "متوسط هدفه "}
              <b className="vxe-num text-[var(--e-tx)]">
                {fmtTarget(
                  isSum
                    ? sumMonths(a.months)
                    : Object.keys(a.months).length
                      ? sumMonths(a.months) / Object.keys(a.months).length
                      : null,
                  o.metric,
                )}
              </b>
            </span>
            {editable ? (
              <button
                type="button"
                className="vxe-btn ms-auto h-8 px-2"
                onClick={() =>
                  onChange({ ...o, allocations: o.allocations.filter((_, j) => j !== k) })
                }
                aria-label="شيل"
                title="شيل"
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {editable ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            className="vxe-btn h-9 px-3 text-sm"
            onClick={() =>
              onChange({ ...o, allocations: [...o.allocations, { dim, ref: "", months: {} }] })
            }
          >
            <Plus className="size-4" aria-hidden /> ضيف{" "}
            {DIM_LABEL[dim] === "الموظفين" ? "موظف" : "سطر"}
          </button>
          {isSum ? (
            <>
              <button type="button" className="vxe-btn h-9 px-3 text-sm" onClick={equalShares}>
                نسب متساوية
              </button>
              <button
                type="button"
                className="vxe-btn on h-9 px-3 text-sm"
                disabled={!rows.length}
                onClick={applyShares}
              >
                وزّع بالنسب على كل الشهور
              </button>
              <span
                className={cn(
                  "vxe-num text-xs",
                  Math.abs(pctSum - 100) < 0.01 ? "vxe-good" : "vxe-warn",
                )}
              >
                مجموع النسب {pctSum}%
              </span>
            </>
          ) : (
            <button
              type="button"
              className="vxe-btn h-9 px-3 text-sm"
              disabled={!rows.length}
              onClick={sameAsCompany}
            >
              نفس هدف الشركة للكل
            </button>
          )}
        </div>
      ) : null}

      {rows.length ? (
        <div className="space-y-2">
          <button
            type="button"
            className="text-sm font-semibold text-[var(--e-accent)]"
            onClick={() => setOpen((x) => !x)}
          >
            {open ? "▾" : "◂"} تفاصيل الشهور
            {bad ? <span className="vxe-bad"> — {bad} شهر مش مظبوط</span> : null}
          </button>
          {open ? (
            <div className="min-w-0 overflow-x-auto rounded-lg border border-[var(--e-line)] bg-[var(--e-card)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-[var(--e-muted)]">
                    <th className="sticky start-0 bg-[var(--e-card)] p-2 text-start">الشهر</th>
                    <th className="p-2 text-start">الشركة</th>
                    {rows.map(({ a, k }) => (
                      <th key={k} className="max-w-[9rem] truncate p-2 text-start">
                        {refLabel(a) === "—" ? "…" : refLabel(a)}
                      </th>
                    ))}
                    {isSum ? <th className="p-2 text-start">الفرق</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => {
                    const gap = gapOf(m);
                    return (
                      <tr key={m} className="border-t border-[var(--e-line)]">
                        <td className="sticky start-0 whitespace-nowrap bg-[var(--e-card)] p-2 text-xs font-semibold">
                          {monthName(m)}
                        </td>
                        <td className="vxe-num whitespace-nowrap p-2 text-[var(--e-tx2)]">
                          {fmtTarget(o.months[m], o.metric)}
                        </td>
                        {rows.map(({ a, k }) => (
                          <td key={k} className="p-1">
                            <NumCell
                              value={a.months[m]}
                              disabled={!editable}
                              onChange={(n) => {
                                const next = { ...a.months };
                                if (n == null) delete next[m];
                                else next[m] = n;
                                setAlloc(k, { ...a, months: next });
                              }}
                            />
                          </td>
                        ))}
                        {isSum ? (
                          <td
                            className={cn(
                              "vxe-num whitespace-nowrap p-2 font-semibold",
                              gap === 0 ? "vxe-good" : "vxe-bad",
                            )}
                          >
                            {gap === 0
                              ? "✓"
                              : `${gap > 0 ? "زيادة " : "ناقص "}${fmtTarget(Math.abs(gap), o.metric)}`}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function NumCell({
  value,
  disabled,
  onChange,
  className,
}: {
  value: number | undefined;
  disabled: boolean;
  onChange: (n: number | null) => void;
  className?: string;
}) {
  const [raw, setRaw] = useState(value == null ? "" : String(value));
  useEffect(() => setRaw(value == null ? "" : String(value)), [value]);
  const n = readNum(raw);
  return (
    <input
      className={cn("vxe-field vxe-num h-9 w-28 px-2", className, Number.isNaN(n) && "vxe-bad")}
      inputMode="decimal"
      disabled={disabled}
      value={raw}
      onChange={(e) => setRaw(e.target.value)}
      onBlur={() => {
        const x = readNum(raw);
        if (x == null) onChange(null);
        else if (!Number.isNaN(x) && x >= 0) onChange(x);
        else setRaw(value == null ? "" : String(value));
      }}
    />
  );
}

export function RefPick({
  dim,
  value,
  disabled,
  taken,
  onPick,
}: {
  dim: PlanDim;
  value: Allocation;
  disabled: boolean;
  taken: Set<string>;
  onPick: (ref: string, label: string) => void;
}) {
  if (dim === "segment" || dim === "service") {
    const refs = dim === "segment" ? SEGMENT_REFS : SERVICE_REFS;
    const label = (r: string) =>
      dim === "segment" ? SEGMENT_LABEL[r as keyof typeof SEGMENT_LABEL] : (SERVICE_LABEL[r] ?? r);
    return (
      <select
        className="vxe-field h-9 w-48"
        disabled={disabled}
        value={value.ref}
        onChange={(e) => onPick(e.target.value, label(e.target.value))}
      >
        <option value="">اختار…</option>
        {refs
          .filter((r) => r === value.ref || !taken.has(r))
          .map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
      </select>
    );
  }
  if (dim === "employee")
    return <StaffPick value={value} disabled={disabled} taken={taken} onPick={onPick} />;
  return <CustomerPick value={value} disabled={disabled} onPick={onPick} />;
}

function StaffPick({
  value,
  disabled,
  taken,
  onPick,
}: {
  value: Allocation;
  disabled: boolean;
  taken: Set<string>;
  onPick: (ref: string, label: string) => void;
}) {
  const staff = useQuery(staffQuery);
  const rows = staff.data ?? [];
  return (
    <select
      className="vxe-field h-9 w-48"
      disabled={disabled}
      value={value.ref}
      onChange={(e) =>
        onPick(e.target.value, rows.find((r) => r.id === e.target.value)?.full_name ?? "")
      }
    >
      <option value="">{staff.isLoading ? "بيحمّل…" : "اختار الموظف…"}</option>
      {value.ref && !rows.some((r) => r.id === value.ref) ? (
        <option value={value.ref}>{value.label || "موظف"}</option>
      ) : null}
      {rows
        .filter((r) => r.id === value.ref || !taken.has(r.id))
        .map((r) => (
          <option key={r.id} value={r.id}>
            {r.full_name}
          </option>
        ))}
    </select>
  );
}

function CustomerPick({
  value,
  disabled,
  onPick,
}: {
  value: Allocation;
  disabled: boolean;
  onPick: (ref: string, label: string) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const found = useQuery({
    ...partySearchQuery({
      q: q.trim(),
      kind: "customer",
      category: null,
      status: "active",
      page: 1,
    }),
    enabled: open && q.trim().length >= 2,
  });
  if (!open || disabled)
    return (
      <button
        type="button"
        className="vxe-field h-9 w-48 truncate text-start"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {value.ref ? value.label || "عميل" : "اختار العميل…"}
      </button>
    );
  return (
    <div className="relative w-48">
      <input
        autoFocus
        className="vxe-field h-9 w-full"
        placeholder="اسم الشركة…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {q.trim().length >= 2 ? (
        <div className="vxe-card absolute z-20 mt-1 max-h-60 w-64 overflow-y-auto p-1">
          {(found.data?.rows ?? []).map((r) => (
            <button
              key={r.id}
              type="button"
              className="block w-full rounded px-2 py-1.5 text-start text-sm hover:bg-[var(--e-sub)]"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(r.id, r.name);
                setOpen(false);
                setQ("");
              }}
            >
              {r.name} <span className="vxe-num text-xs text-[var(--e-muted)]">{r.code}</span>
            </button>
          ))}
          {found.data && !found.data.rows.length ? (
            <p className="p-2 text-xs text-[var(--e-muted)]">مفيش عميل بالاسم ده.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
