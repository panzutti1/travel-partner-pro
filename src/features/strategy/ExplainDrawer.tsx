// «إزاي اتحسب؟» — the drawer every figure of «القيادة التنفيذية» opens: the definition, the filters it was read
// with, its inputs and the real records behind it (public.strategy_explain). Desktop: 520 px from the left;
// phones: full screen. Closing it leaves the page where it was (the page is not re-rendered or scrolled).
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, FileText, FunctionSquare, Info } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { explainQuery, type ExplainFilter, type ExplainRow } from "./api";
import { METRICS, REASON_LABEL, SEGMENT_LABEL, STAGE_LABEL, fmtMoney, type Period } from "./model";

export type DrawerTarget = {
  key: string;
  /** what the figure shows now, as on the card */
  value: string;
  filter?: ExplainFilter;
  /** extra words: the slice that was clicked (a segment, a service, a customer) */
  slice?: string;
  /** the inputs of a ratio or a sum, shown as «المدخلات» */
  inputs?: [string, string][];
};

export function ExplainDrawer({
  target,
  period,
  asOf,
  demo,
  partial,
  onClose,
}: {
  target: DrawerTarget | null;
  period: Period;
  asOf: string;
  demo: boolean;
  partial: string[];
  onClose: () => void;
}) {
  const def = target ? METRICS[target.key] : null;
  const q = useQuery(
    explainQuery(demo || !def?.metric ? null : def.metric, period.from, asOf, target?.filter ?? {}),
  );
  return (
    <Sheet open={!!target} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="left"
        className="vxe-drawer w-full max-w-none overflow-y-auto p-0 sm:w-[520px] sm:max-w-[520px]"
      >
        {target && def ? (
          <div className="space-y-5 p-5">
            <div className="space-y-1 pe-8">
              <SheetTitle className="flex items-center gap-2 text-xl font-bold">
                <Info className="size-5 text-[var(--e-accent)]" aria-hidden />
                إزاي اتحسب؟
              </SheetTitle>
              <SheetDescription className="text-sm text-[var(--e-tx2)]">
                {def.title}
                {target.slice ? ` — ${target.slice}` : ""}
              </SheetDescription>
            </div>

            <div className="vxe-sub rounded-xl p-4">
              <div className="text-xs text-[var(--e-muted)]">القيمة دلوقتي</div>
              <div className="vxe-num text-[26px] font-bold">{target.value}</div>
              {demo ? (
                <div className="vxe-chip vxe-warn mt-2">بيانات تجريبية — مش أرقام الشركة</div>
              ) : null}
              {!demo && partial.length ? (
                <div className="vxe-chip vxe-warn mt-2">بيانات ناقصة: {partial.join("، ")}</div>
              ) : null}
            </div>

            <Block icon={FunctionSquare} title="طريقة الحساب">
              <p className="leading-7">{def.formula}</p>
              <p className="mt-2 text-xs text-[var(--e-muted)]">التاريخ المعتمد: {def.date}</p>
            </Block>

            <Block icon={Info} title="الفلاتر">
              <ul className="space-y-1 text-sm">
                <li>
                  الفترة: <span className="vxe-num">{period.from}</span> ←{" "}
                  <span className="vxe-num">{period.to}</span>
                </li>
                <li>
                  حتى تاريخ: <span className="vxe-num">{asOf}</span>
                </li>
                <li>النطاق: الشركة كلها</li>
                {target.slice ? <li>الجزء: {target.slice}</li> : null}
              </ul>
            </Block>

            {target.inputs?.length ? (
              <Block icon={FunctionSquare} title="المدخلات">
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                  {target.inputs.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-[var(--e-tx2)]">{k}</dt>
                      <dd className="vxe-num text-end font-semibold">{v}</dd>
                    </div>
                  ))}
                </dl>
              </Block>
            ) : null}

            <Block icon={FileText} title="مصادر البيانات">
              <ul className="list-disc space-y-1 ps-5 text-sm">
                {def.sources.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </Block>

            <Block icon={FileText} title="الحجوزات والمستندات">
              {demo ? (
                <p className="text-sm text-[var(--e-tx2)]">
                  البيانات التجريبية مالهاش مستندات. اقفل «بيانات تجريبية» عشان تشوف الحقيقي.
                </p>
              ) : !def.metric ? (
                <p className="text-sm text-[var(--e-tx2)]">
                  الرقم ده محسوب من الأرقام اللي فوق (المدخلات)، افتح كل واحد منهم تشوف مستنداته.
                </p>
              ) : q.isLoading ? (
                <p className="text-sm text-[var(--e-muted)]">بيحمّل…</p>
              ) : q.error ? (
                <p className="text-sm text-[var(--e-bad)]">{(q.error as Error).message}</p>
              ) : q.data && q.data.rows.length ? (
                <>
                  <Rows metric={target.key} rows={q.data.rows} />
                  <p className="mt-2 text-xs text-[var(--e-muted)]">
                    {q.data.total_rows > q.data.rows.length
                      ? `أول ${q.data.rows.length} من ${q.data.total_rows}`
                      : `${q.data.total_rows} سجل`}
                    {" · آخر تحديث "}
                    <span className="vxe-num">
                      {new Date(q.data.computed_at).toLocaleString("en-GB")}
                    </span>
                  </p>
                </>
              ) : (
                <p className="text-sm text-[var(--e-tx2)]">مفيش سجلات في الفترة دي.</p>
              )}
            </Block>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Block({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Info;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--e-tx2)]">
        <Icon className="size-4" aria-hidden />
        {title}
      </h3>
      <div>{children}</div>
    </section>
  );
}

function Rows({ metric, rows }: { metric: string; rows: ExplainRow[] }) {
  const completion = ["ops_done", "fin_settled", "completed"].includes(metric);
  return (
    <ul className="divide-y divide-[var(--e-line)] overflow-hidden rounded-xl border border-[var(--e-line)]">
      {rows.map((r, i) => (
        <li key={`${r.id}-${i}`} className="space-y-1 p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              {r.kind === "addition" ? (
                <span className="font-semibold">{r.ref}</span>
              ) : (
                <Link
                  to="/booking-stages"
                  search={{ open: r.id } as never}
                  className="vxe-num inline-flex items-center gap-1 font-semibold text-[var(--e-accent)] hover:underline"
                >
                  {r.ref}
                  <ExternalLink className="size-3.5" aria-hidden />
                </Link>
              )}
              {r.booking && r.booking !== r.ref ? (
                <span className="vxe-num text-xs text-[var(--e-muted)]">حجز {r.booking}</span>
              ) : null}
            </span>
            {completion ? null : (
              <span className="vxe-num font-semibold">
                {fmtMoney(r.amount ?? null, r.currency ?? "EGP")}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--e-tx2)]">
            {r.customer ? <span>{r.customer}</span> : null}
            {r.segment ? <span>{SEGMENT_LABEL[r.segment]}</span> : null}
            {r.service ? <span>{r.service}</span> : null}
            {r.stage ? <span>{STAGE_LABEL[r.stage] ?? r.stage}</span> : null}
            {r.day ? <span className="vxe-num">{r.day}</span> : null}
            {r.seller ? <span>باعه: {r.seller}</span> : null}
            {r.cost != null && r.sell != null ? (
              <span className="vxe-num">
                بيع {fmtMoney(r.sell, r.currency)} · تكلفة {fmtMoney(r.cost, r.currency)}
              </span>
            ) : null}
            {r.due != null ? (
              <span className="vxe-num">
                مستحق {fmtMoney(r.due, r.currency)} · مدفوع مؤكد {fmtMoney(r.paid ?? 0, r.currency)}
              </span>
            ) : null}
          </div>
          {completion ? (
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span className={r.ops_done ? "vxe-chip vxe-good" : "vxe-chip"}>
                {r.ops_done ? "مكتمل تشغيلياً" : "لسه بيتنفذ"}
              </span>
              <span className={r.fin_settled ? "vxe-chip vxe-good" : "vxe-chip"}>
                {r.fin_settled ? "مكتمل مالياً" : "مش مقفول مالياً"}
              </span>
              {(r.reasons ?? []).map((x) => (
                <span key={x} className="vxe-chip vxe-warn">
                  {REASON_LABEL[x] ?? x}
                </span>
              ))}
            </div>
          ) : null}
          {r.note ? <div className="text-xs text-[var(--e-warn)]">{r.note}</div> : null}
        </li>
      ))}
    </ul>
  );
}
