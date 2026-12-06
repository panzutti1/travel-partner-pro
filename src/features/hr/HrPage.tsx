// الموارد البشرية: my day (check in/out, balances, leaves), the team's attendance, leave approvals,
// the employee files and the settings (company location, hours, holidays).
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ClipboardCheck, Gift, History, MapPin, Plus, Save, UserPlus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { ActionDialog } from "@/features/operations/components";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { parseLocation } from "@/features/hotels/profile";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import {
  applyPayroll,
  cancelLeave,
  configQuery,
  createNoLoginStaff,
  currentPosition,
  decideAttendance,
  decideLeave,
  employeesQuery,
  hrKeys,
  leavesQuery,
  markDay,
  markHistoryQuery,
  payrollPreviewQuery,
  saveConfig,
  saveEmployee,
  sheetQuery,
} from "./api";
import { ProcessesTab, ReviewsTab } from "./Lifecycle";
import { PunchCard } from "./PunchButton";
import { BonusDeduction, BonusDeductionDialog } from "./BonusDeduction";
import { LeaveDialog } from "./LeaveDialog";
import {
  CONTRACT_LABEL,
  LEAVE_LABEL,
  LEAVE_STATUS_LABEL,
  MARK_WORD,
  STATUS_LABEL,
  STATUS_TONE,
  WEEKDAY_NAMES,
  hhmm,
  markable,
  minutesText,
  summarize,
  timeCairo,
  type Employee,
  type LeaveKind,
  type SheetRow,
} from "./model";

type Tab = "me" | "team" | "leaves" | "staff" | "process" | "reviews" | "pay" | "settings";
const n = (v: number) => v.toLocaleString("ar-EG");
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;

function Badge({ status }: { status: SheetRow["status"] }) {
  return <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>;
}

export function HrPage() {
  const { allows, profile } = useAuth();
  const admin = allows("hr.manage");
  const emps = useQuery(employeesQuery);
  const hasTeam = admin || (emps.data ?? []).some((e) => e.user_id !== profile?.id);
  const [tab, setTab] = useState<Tab>("me");
  const tabs = [
    ["me", "حضوري وإجازاتي"],
    ...(hasTeam ? ([["team", "حضور الفريق"], ["leaves", "طلبات الإجازات"]] as const) : []),
    ...(admin ? ([["staff", "ملفات الموظفين"], ["process", "الاستقبال وإنهاء الخدمة"]] as const) : []),
    ["reviews", "تقييم الأداء"],
    ...(admin || allows("payroll.manage") ? ([["pay", "الحضور والمرتبات"]] as const) : []),
    ...(admin ? ([["settings", "الإعدادات"]] as const) : []),
  ] as const;
  return (
    <div className="space-y-5">
      <div className="inline-flex flex-wrap rounded-lg border bg-muted/40 p-0.5 text-sm" role="tablist">
        {tabs.map(([k, text]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("rounded-md px-4 py-1.5 font-medium transition-colors", tab === k ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
          >
            {text}
          </button>
        ))}
      </div>
      {tab === "me" && <MyDay me={emps.data?.find((e) => e.user_id === profile?.id)} />}
      {tab === "team" && hasTeam && <TeamAttendance />}
      {tab === "leaves" && hasTeam && <LeaveApprovals admin={admin} staff={markable(emps.data ?? [], profile?.id, admin)} />}
      {tab === "staff" && admin && <Staff list={emps.data ?? []} loading={emps.isLoading} error={emps.error} />}
      {tab === "process" && admin && <ProcessesTab />}
      {tab === "reviews" && <ReviewsTab admin={admin} />}
      {tab === "pay" && (admin || allows("payroll.manage")) && <PayrollLink canApply={allows("payroll.manage")} />}
      {tab === "settings" && admin && <Settings />}
    </div>
  );
}

/* ───────────────────────── my day ───────────────────────── */
function MyDay({ me }: { me: Employee | undefined }) {
  const today = todayCairo();
  const { profile } = useAuth();
  const sheet = useQuery(sheetQuery(monthStart(today), today, profile?.id ?? ""));
  const mine = useQuery(leavesQuery("mine"));
  const qc = useQueryClient();
  const [dlg, setDlg] = useState(false);
  const b = me?.balance;
  const rows = [...(sheet.data ?? [])].reverse();
  const sum = summarize(sheet.data ?? [])[0];
  return (
    <div className="space-y-4">
      <PunchCard />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="إجازة سنوية متبقية" value={b ? `${n(b.annual_total - b.annual_used)} / ${n(b.annual_total)}` : "—"} hint={b && b.hire_known === false ? "تاريخ التعيين غير مسجّل (محسوبة 21 يوم)" : "حسب سنين الخدمة"} />
        <Stat label="عارضة متبقية" value={b ? `${n(b.casual_total - b.casual_used)} / ${n(b.casual_total)}` : "—"} hint="بحد أقصى يومين في المرة" />
        <Stat label="حضور الشهر" value={sum ? n(sum.present + sum.late) : "—"} hint={sum ? `${n(sum.late)} تأخير · ${n(sum.absent)} غياب` : undefined} />
        <Stat label="دقائق التأخير" value={sum ? minutesText(sum.lateMin) : "—"} hint="هذا الشهر" />
      </div>
      <section className="vx-card space-y-3 rounded-2xl border p-4">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-base font-semibold">إجازاتي</h3>
          <Button size="sm" className="ms-auto" onClick={() => setDlg(true)}>
            <Plus className="size-4" />
            طلب إجازة
          </Button>
        </div>
        {mine.error ? <ErrorBox error={mine.error} /> : !mine.data ? <Loading label="جارٍ التحميل" /> : mine.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">مفيش طلبات إجازة.</p>
        ) : (
          <ul className="divide-y text-sm">
            {mine.data.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <b>{LEAVE_LABEL[l.kind]}</b>
                <span>{dateAr(l.from_date)} ← {dateAr(l.to_date)}</span>
                <span className="text-muted-foreground">{n(l.days)} يوم</span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs", l.status === "approved" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : l.status === "pending" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{LEAVE_STATUS_LABEL[l.status]}</span>
                {l.decision_note && <span className="text-xs text-muted-foreground">{l.decision_note}</span>}
                {(l.status === "pending" || (l.status === "approved" && l.from_date > today)) && (
                  <Button size="sm" variant="ghost" className="ms-auto text-bad" onClick={async () => { try { await cancelLeave(l.id); void qc.invalidateQueries({ queryKey: hrKeys.all }); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الإلغاء"); } }}>إلغاء الطلب</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="vx-card space-y-3 rounded-2xl border p-4">
        <h3 className="font-display text-base font-semibold">حضوري الشهر ده</h3>
        {sheet.error ? <ErrorBox error={sheet.error} /> : !sheet.data ? <Loading label="جارٍ التحميل" /> : (
          <div className="vx-scroll max-h-96 overflow-auto rounded-xl border">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="sticky top-0 bg-muted/60 text-xs text-muted-foreground"><tr>{["اليوم", "الحالة", "حضور", "انصراف", "ساعات", "تأخير"].map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y">
                {rows.filter((r) => r.status !== "future").map((r) => (
                  <tr key={r.day}>
                    <td className="whitespace-nowrap px-3 py-1.5">{dateAr(r.day)}</td>
                    <td className="px-3 py-1.5"><Badge status={r.status} /></td>
                    <td className="px-3 py-1.5">{timeCairo(r.check_in_at)}</td>
                    <td className="px-3 py-1.5">{timeCairo(r.check_out_at)}</td>
                    <td className="px-3 py-1.5">{minutesText(r.worked_min)}</td>
                    <td className="px-3 py-1.5">{r.late_min ? minutesText(r.late_min) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {dlg && <LeaveDialog onClose={() => setDlg(false)} />}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string | undefined }) {
  return (
    <div className="vx-card rounded-2xl border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-display text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/* ───────────────────────── team ───────────────────────── */
function TeamAttendance() {
  const today = todayCairo();
  const qc = useQueryClient();
  const [day, setDay] = useState(today);
  const [view, setView] = useState<"day" | "month">("day");
  const from = view === "day" ? day : monthStart(day);
  const to = view === "day" ? day : (() => { const x = new Date(`${monthStart(day)}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); const e = x.toISOString().slice(0, 10); return e > today ? today : e; })();
  const q = useQuery(sheetQuery(from, to < from ? from : to));
  const [dlg, setDlg] = useState<{ row: SheetRow; approve: boolean } | null>(null);
  const [absent, setAbsent] = useState<SheetRow | null>(null);
  const [hist, setHist] = useState<SheetRow | null>(null);
  const rows = q.data ?? [];
  async function markPresent(r: SheetRow) {
    try {
      await markDay(r.user_id, r.day, "present");
      toast.success(`${r.name}: حاضر`);
      void qc.invalidateQueries({ queryKey: hrKeys.all });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر التسجيل");
    }
  }
  const count = (s: SheetRow["status"]) => rows.filter((r) => r.status === s).length;
  const summary = useMemo(() => summarize(rows), [rows]);
  return (
    <div className="space-y-4">
      <div className="vx-card flex flex-wrap items-center gap-2 rounded-2xl border p-3">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
          {([["day", "يومي"], ["month", "ملخص الشهر"]] as const).map(([k, t]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={cn("rounded-md px-3 py-1.5 font-medium", view === k ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t}</button>
          ))}
        </div>
        <Input type="date" aria-label="اليوم" className="h-9 w-40" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <Loading label="جارٍ التحميل" /> : view === "day" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <Stat label="حاضر" value={n(count("present") + count("late"))} />
            <Stat label="متأخر" value={n(count("late"))} />
            <Stat label="لسه/غايب" value={n(count("absent") + count("not_yet"))} />
            <Stat label="في إجازة" value={n(count("leave"))} />
            <Stat label="مستني موافقة" value={n(count("pending"))} />
            <Stat label="راحة/عطلة" value={n(count("weekend") + count("holiday"))} />
          </div>
          <div className="vx-scroll overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[52rem] text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{["الموظف", "الحالة", "حضور", "انصراف", "ساعات", "تأخير", "المسافة", "ملاحظة", ""].map((h, i) => <th key={i} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.user_id} className="align-top">
                    <td className="px-3 py-2"><b>{r.name}</b><span className="block text-xs text-muted-foreground">{r.job_title}</span></td>
                    <td className="px-3 py-2">
                      <Badge status={r.status} />
                      {r.leave_kind && <span className="ms-1 text-xs text-muted-foreground">{LEAVE_LABEL[r.leave_kind as LeaveKind]}</span>}
                      {r.auto && (
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          {r.marked_by ? `سجّله ${r.marked_by}${r.marked_at ? ` — ${dateAr(r.marked_at.slice(0, 10))} ${timeCairo(r.marked_at)}` : ""}` : "من غير أكونت · تلقائي"}
                          {r.mark_note ? ` · ${r.mark_note}` : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{timeCairo(r.check_in_at)}</td>
                    <td className="px-3 py-2">{timeCairo(r.check_out_at)}</td>
                    <td className="px-3 py-2">{minutesText(r.worked_min)}</td>
                    <td className="px-3 py-2">{r.late_min ? minutesText(r.late_min) : "—"}</td>
                    <td className="px-3 py-2 text-xs">{r.in_distance != null ? `${n(r.in_distance)} م` : "—"}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{r.reason}</td>
                    <td className="px-3 py-2">
                      {r.can_mark && (r.status === "present" || r.status === "absent") && (
                        <div className="flex flex-wrap gap-1.5">
                          <Button size="sm" variant={r.status === "present" ? "default" : "outline"} onClick={() => void markPresent(r)}><Check className="size-3.5" />حاضر</Button>
                          <Button size="sm" variant="outline" className={cn(r.status === "absent" && "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300")} onClick={() => setAbsent(r)}><X className="size-3.5" />غايب</Button>
                          <Button size="sm" variant="ghost" onClick={() => setHist(r)}><History className="size-3.5" />السجل</Button>
                        </div>
                      )}
                      {(r.in_state === "pending" || r.out_state === "pending") && r.attendance_id && (
                        <div className="flex gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => setDlg({ row: r, approve: true })}><Check className="size-3.5" />موافقة</Button>
                          <Button size="sm" variant="ghost" className="text-bad" onClick={() => setDlg({ row: r, approve: false })}><X className="size-3.5" />رفض</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="vx-scroll overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{["الموظف", "أيام حضور", "تأخير", "غياب", "إجازات", "دقائق تأخير", "ساعات العمل"].map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y tabular-nums">
              {summary.map((s) => (
                <tr key={s.user_id}><td className="px-3 py-2 font-medium">{s.name}</td><td className="px-3 py-2">{n(s.present + s.late)}</td><td className="px-3 py-2">{n(s.late)}</td><td className={cn("px-3 py-2", s.absent > 0 && "text-bad font-semibold")}>{n(s.absent)}</td><td className="px-3 py-2">{n(s.leave)}</td><td className="px-3 py-2">{minutesText(s.lateMin)}</td><td className="px-3 py-2">{minutesText(s.workedMin)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {absent && (
        <ActionDialog
          title={`${absent.name} غايب يوم ${dateAr(absent.day)}`}
          description="هيتحسب غياب في الحضور والمرتب. تقدر ترجّعه «حاضر» لحد ما مرتب الشهر يتعتمد."
          submitLabel="سجّل غياب"
          destructive
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onClose={() => setAbsent(null)}
          onSubmit={async (note) => {
            await markDay(absent.user_id, absent.day, "absent", note);
            toast.success("اتسجل الغياب");
            void qc.invalidateQueries({ queryKey: hrKeys.all });
          }}
        />
      )}
      {hist && <MarkHistoryDialog row={hist} onClose={() => setHist(null)} />}
      {dlg && (
        <ActionDialog
          title={dlg.approve ? `موافقة على تسجيل ${dlg.row.name}` : `رفض تسجيل ${dlg.row.name}`}
          description={`${dlg.row.reason ?? ""}${dlg.row.in_distance != null ? ` — على بعد ${n(dlg.row.in_distance)} متر من الشركة` : ""}`}
          submitLabel={dlg.approve ? "موافقة" : "رفض"}
          destructive={!dlg.approve}
          needReason={!dlg.approve}
          reasonLabel={dlg.approve ? "ملاحظة (اختياري)" : "سبب الرفض"}
          onClose={() => setDlg(null)}
          onSubmit={async (note) => {
            await decideAttendance(dlg.row.attendance_id!, dlg.approve, note);
            toast.success("تم");
            void qc.invalidateQueries({ queryKey: hrKeys.all });
          }}
        />
      )}
    </div>
  );
}

/** who marked what for an employee without an account (owner 2026-12-02: «كل غياب أو تعديل يتسجل مين عمله وإمتى») */
function MarkHistoryDialog({ row, onClose }: { row: SheetRow; onClose: () => void }) {
  const q = useQuery(markHistoryQuery(row.user_id));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>سجل حضور {row.name}</DialogTitle>
        <DialogDescription>كل تغيير: اليوم، من إيه لإيه، مين عمله وإمتى.</DialogDescription>
        {q.error ? <ErrorBox error={q.error} /> : !q.data ? <Loading label="جارٍ التحميل" /> : q.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">مفيش تعديلات — كل الأيام اتحسبت حضور تلقائي.</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-auto text-sm">
            {q.data.map((h, i) => (
              <li key={i} className="py-2">
                <b>{dateAr(h.day)}</b>: {MARK_WORD[h.old] ?? h.old} ← <b>{MARK_WORD[h.new] ?? h.new}</b>
                <span className="block text-xs text-muted-foreground">{h.by ?? "—"} · {dateAr(h.at.slice(0, 10))} {timeCairo(h.at)}{h.note ? ` · ${h.note}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ───────────────────────── leave approvals ───────────────────────── */
function LeaveApprovals({ admin, staff }: { admin: boolean; staff: Employee[] }) {
  const qc = useQueryClient();
  const q = useQuery(leavesQuery(admin ? "all" : "team"));
  const [dlg, setDlg] = useState<{ id: string; name: string; approve: boolean } | null>(null);
  const [ask, setAsk] = useState(false);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  return (
    <section className="vx-card space-y-3 rounded-2xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 font-display text-base font-semibold"><ClipboardCheck className="size-4" />طلبات الإجازات</h3>
        {staff.length > 0 && (
          <Button size="sm" className="ms-auto" onClick={() => setAsk(true)}><Plus className="size-4" />اطلب إجازة لموظف</Button>
        )}
      </div>
      {q.data.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">مفيش طلبات.</p> : (
        <ul className="divide-y text-sm">
          {q.data.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
              <b className="min-w-32">{l.name}</b>
              <span>{LEAVE_LABEL[l.kind]}</span>
              <span>{dateAr(l.from_date)} ← {dateAr(l.to_date)}</span>
              <span className="text-muted-foreground">{n(l.days)} يوم</span>
              {l.reason && <span className="text-xs text-muted-foreground">{l.reason}</span>}
              {l.on_behalf && <span className="text-xs text-muted-foreground">طلبها {l.requested_by ?? "—"} بالنيابة عنه</span>}
              <span className={cn("rounded-full px-2 py-0.5 text-xs", l.status === "approved" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : l.status === "pending" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{LEAVE_STATUS_LABEL[l.status]}</span>
              {l.can_decide && (
                <span className="ms-auto flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setDlg({ id: l.id, name: l.name, approve: true })}><Check className="size-3.5" />موافقة</Button>
                  <Button size="sm" variant="ghost" className="text-bad" onClick={() => setDlg({ id: l.id, name: l.name, approve: false })}><X className="size-3.5" />رفض</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {dlg && (
        <ActionDialog
          title={dlg.approve ? `موافقة على إجازة ${dlg.name}` : `رفض إجازة ${dlg.name}`}
          submitLabel={dlg.approve ? "موافقة" : "رفض"}
          destructive={!dlg.approve}
          needReason={!dlg.approve}
          reasonLabel={dlg.approve ? "ملاحظة (اختياري)" : "سبب الرفض"}
          onClose={() => setDlg(null)}
          onSubmit={async (note) => {
            await decideLeave(dlg.id, dlg.approve, note);
            toast.success("تم");
            void qc.invalidateQueries({ queryKey: hrKeys.all });
          }}
        />
      )}
      {ask && <LeaveDialog onClose={() => setAsk(false)} staff={staff.map((e) => ({ user_id: e.user_id, name: e.name }))} />}
    </section>
  );
}

/* ───────────────────────── employee files ───────────────────────── */
function Staff({ list, loading, error }: { list: Employee[]; loading: boolean; error: unknown }) {
  const [edit, setEdit] = useState<Employee | null>(null);
  const [add, setAdd] = useState(false);
  if (error) return <ErrorBox error={error} />;
  if (loading) return <Loading label="جارٍ التحميل" />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">سواق، أوفيس بوي أو أي حد مالوش أكونت: بيتحسب حاضر كل يوم شغل إلا لو المسؤول عنه سجّله غياب.</p>
        <Button size="sm" className="ms-auto" onClick={() => setAdd(true)}><UserPlus className="size-4" />موظف من غير أكونت</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((e) => (
          <button key={e.user_id} type="button" onClick={() => setEdit(e)} className="vx-card flex items-start gap-3 rounded-2xl border p-4 text-start transition-shadow hover:shadow-lg">
            <PersonAvatar name={e.name} path={e.avatar_path ?? undefined} size={44} />
            <span className="min-w-0 flex-1 space-y-0.5">
              <b className="block truncate">{e.name}</b>
              <span className="block truncate text-xs text-muted-foreground">{e.job_title || "—"}{e.department ? ` · ${e.department}` : ""}</span>
              <span className="block text-xs text-muted-foreground">
                {e.hire_date ? `تعيين ${dateAr(e.hire_date)}` : "تاريخ التعيين غير مسجّل"} · {CONTRACT_LABEL[e.contract_type]}
              </span>
              <span className="block text-xs text-muted-foreground">المدير: {e.manager ?? "—"}</span>
              {e.no_login && (
                <span className="block text-xs text-amber-700 dark:text-amber-300">من غير أكونت · المسؤول عن غياباته: {e.attendance_by_name ?? "—"}</span>
              )}
              {e.status === "terminated" && <span className="inline-block rounded-full bg-rose-500/15 px-2 text-xs text-rose-700 dark:text-rose-300">منتهي الخدمة</span>}
            </span>
          </button>
        ))}
      </div>
      {edit && <EmployeeDialog e={edit} all={list} onClose={() => setEdit(null)} />}
      {add && <NoLoginDialog all={list} onClose={() => setAdd(false)} />}
    </>
  );
}

function EmployeeDialog({ e, all, onClose }: { e: Employee; all: Employee[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const [f, setF] = useState({
    employee_no: e.employee_no ?? "", hire_date: e.hire_date ?? "", manager_id: e.manager_id ?? "", department: e.department,
    phone: e.phone, emergency_name: e.emergency_name, emergency_phone: e.emergency_phone, contract_type: e.contract_type,
    probation_end: e.probation_end ?? "", status: e.status, end_date: e.end_date ?? "", notes: e.notes,
  });
  const [by, setBy] = useState(e.attendance_by ?? "");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const txt = (k: "employee_no" | "department" | "phone" | "emergency_name" | "emergency_phone", label: string) => (
    <div className="space-y-1.5"><Label>{label}</Label><Input value={f[k]} onChange={(ev) => set(k, ev.target.value)} /></div>
  );
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && !busy && onClose()}
      title={`ملف ${e.name}`}
      description={e.job_title ?? ""}
      submitLabel="حفظ"
      busy={busy}
      onSubmit={async () => {
        setBusy(true);
        try {
          await saveEmployee(e.user_id, { ...f, ...(e.no_login ? { attendance_by: by } : {}) });
          toast.success("اتحفظ");
          void qc.invalidateQueries({ queryKey: hrKeys.all });
          onClose();
        } catch (er) {
          toast.error(er instanceof Error ? er.message : "تعذر الحفظ");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {txt("employee_no", "الرقم الوظيفي")}
        {txt("department", "القسم")}
        <div className="space-y-1.5"><Label>تاريخ التعيين</Label><Input type="date" value={f.hire_date} onChange={(ev) => set("hire_date", ev.target.value)} /></div>
        <div className="space-y-1.5"><Label>المدير المباشر</Label>
          <NativeSelect value={f.manager_id} onChange={(ev) => set("manager_id", ev.target.value)}>
            <option value="">— بدون —</option>
            {all.filter((x) => x.user_id !== e.user_id).map((x) => <option key={x.user_id} value={x.user_id}>{x.name}</option>)}
          </NativeSelect></div>
        {e.no_login && (
          <div className="space-y-1.5"><Label>المسؤول عن غياباته</Label>
            <NativeSelect value={by} onChange={(ev) => setBy(ev.target.value)}>
              {accountHolders(all, e.user_id).map((x) => <option key={x.user_id} value={x.user_id}>{x.name}</option>)}
            </NativeSelect></div>
        )}
        <div className="space-y-1.5"><Label>نوع التعاقد</Label>
          <NativeSelect value={f.contract_type} onChange={(ev) => set("contract_type", ev.target.value as Employee["contract_type"])}>
            {Object.entries(CONTRACT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect></div>
        <div className="space-y-1.5"><Label>نهاية فترة الاختبار</Label><Input type="date" value={f.probation_end} onChange={(ev) => set("probation_end", ev.target.value)} /></div>
        {txt("phone", "موبايل الموظف")}
        {txt("emergency_name", "جهة اتصال للطوارئ")}
        {txt("emergency_phone", "موبايل الطوارئ")}
        <div className="space-y-1.5"><Label>الحالة</Label>
          <NativeSelect value={f.status} onChange={(ev) => set("status", ev.target.value as "active" | "terminated")}>
            <option value="active">على رأس العمل</option><option value="terminated">منتهي الخدمة</option>
          </NativeSelect></div>
        {f.status === "terminated" && <div className="space-y-1.5"><Label>تاريخ ترك العمل</Label><Input type="date" value={f.end_date} onChange={(ev) => set("end_date", ev.target.value)} /></div>}
        <div className="space-y-1.5 sm:col-span-2"><Label>ملاحظات</Label><Textarea rows={2} value={f.notes} onChange={(ev) => set("notes", ev.target.value)} /></div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">رصيد الإجازة السنوية بيتحسب من تاريخ التعيين (15 / 21 / 30 يوم حسب سنين الخدمة).</p>
      {/* مكافأة / خصم — the general manager only (owner 2026-11-28) */}
      {allows("payroll.approve") && <BonusDeduction userId={e.user_id} name={e.name} />}
    </FormDialog>
  );
}

/** active employees with an account (who can be responsible for someone's attendance) */
const accountHolders = (all: Employee[], not?: string) =>
  all.filter((x) => !x.no_login && x.is_active && x.status === "active" && x.user_id !== not);

/** «موظف من غير أكونت» (owner 2026-12-02): name, job, phone, start date and who marks his absences — no login ever. */
function NoLoginDialog({ all, onClose }: { all: Employee[]; onClose: () => void }) {
  const qc = useQueryClient();
  const holders = accountHolders(all);
  const [f, setF] = useState({ name: "", jobTitle: "", phone: "", hireDate: "", department: "", attendanceBy: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="موظف من غير أكونت"
      description="مش هيدخل السيستم خالص. بيتحسب حاضر كل يوم شغل، والمسؤول عنه بيسجّل غيابه أو يطلب له إجازة. مرتبه بيتظبط من «الحضور والمرتبات» زي أي موظف."
      submitLabel="ضيفه"
      busy={busy}
      onSubmit={async () => {
        if (f.name.trim().length < 2) return void toast.error("اكتب اسم الموظف");
        if (!f.attendanceBy) return void toast.error("اختار المسؤول عن غياباته");
        setBusy(true);
        try {
          await createNoLoginStaff(f);
          toast.success("اتضاف — بيتحسب حاضر من النهارده");
          void qc.invalidateQueries({ queryKey: hrKeys.all });
          onClose();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "تعذر الإضافة");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label>الاسم</Label><Input value={f.name} onChange={(e) => set("name", e.target.value)} /></div>
        <div className="space-y-1.5"><Label>الوظيفة</Label><Input placeholder="سواق، أوفيس بوي…" value={f.jobTitle} onChange={(e) => set("jobTitle", e.target.value)} /></div>
        <div className="space-y-1.5"><Label>الموبايل (اختياري)</Label><Input value={f.phone} onChange={(e) => set("phone", e.target.value)} /></div>
        <div className="space-y-1.5"><Label>تاريخ التعيين (اختياري)</Label><Input type="date" value={f.hireDate} onChange={(e) => set("hireDate", e.target.value)} /></div>
        <div className="space-y-1.5"><Label>القسم (اختياري)</Label><Input value={f.department} onChange={(e) => set("department", e.target.value)} /></div>
        <div className="space-y-1.5 sm:col-span-2"><Label>المسؤول عن غياباته</Label>
          <NativeSelect value={f.attendanceBy} onChange={(e) => set("attendanceBy", e.target.value)}>
            <option value="">— اختار موظف —</option>
            {holders.map((x) => <option key={x.user_id} value={x.user_id}>{x.name}</option>)}
          </NativeSelect></div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">الحضور بيتحسب من النهارده بس (مش بأثر رجعي)، حتى لو تاريخ التعيين أقدم.</p>
    </FormDialog>
  );
}

/* ───────────────────────── attendance → payroll ───────────────────────── */
function PayrollLink({ canApply }: { canApply: boolean }) {
  const qc = useQueryClient();
  const today = todayCairo();
  const [month, setMonth] = useState(() => { const x = new Date(`${monthStart(today)}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() - 1); return x.toISOString().slice(0, 7); });
  const q = useQuery(payrollPreviewQuery(`${month}-01`));
  const [busy, setBusy] = useState(false);
  // «مكافأة / خصم» — the general manager only (owner 2026-11-28)
  const gm = useAuth().allows("payroll.approve");
  const [bonusFor, setBonusFor] = useState<{ id: string; name: string } | null>(null);
  const money = (v: number) => v.toLocaleString("ar-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const d = q.data;
  const total = d.rows.reduce((s, r) => s + r.absence_amount + r.late_amount, 0);
  const pending = d.rows.filter((r) => r.applied === 0 && r.absence_amount + r.late_amount > 0).length;
  const noSalary = d.rows.filter((r) => r.base === 0).length;
  return (
    <section className="vx-card space-y-3 rounded-2xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="month" aria-label="الشهر" className="h-9 w-44" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <span className="text-sm text-muted-foreground">الخصومات بتتحسب من الغياب بدون إذن وإجازات بدون أجر والتأخير، وبتتحوّل لخصومات في المرتبات والحسابات بتراجعها قبل الاعتماد.</span>
        <span className="ms-auto font-display text-lg font-semibold tabular-nums">{money(total)} ج.م</span>
        {canApply && (
          <Button disabled={busy || !d.closed || d.approved || pending === 0} onClick={async () => {
            setBusy(true);
            try { const c = await applyPayroll(`${month}-01`); toast.success(`اتحوّل ${n(c)} خصم لمرتبات الشهر`); void qc.invalidateQueries({ queryKey: hrKeys.all }); void qc.invalidateQueries({ queryKey: ["payroll"] }); }
            catch (e) { toast.error(e instanceof Error ? e.message : "تعذر التحويل"); } finally { setBusy(false); }
          }}>حوّل للمرتبات{pending > 0 ? ` (${n(pending)})` : ""}</Button>
        )}
      </div>
      {!d.closed && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">الشهر لسه ما خلصش: الأرقام لحد امبارح، والتحويل للمرتبات بعد نهاية الشهر.</p>}
      {d.approved && <p className="rounded-lg bg-muted px-3 py-2 text-sm">مرتبات الشهر ده اتعتمدت، مفيش تحويل تاني.</p>}
      {noSalary > 0 && <p className="text-xs text-muted-foreground">{n(noSalary)} موظف مرتبهم الأساسي مش مسجّل في «المرتبات»، فخصومهم صفر.</p>}
      <div className="vx-scroll overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{["الموظف", "المرتب الأساسي", "غياب (يوم)", "إجازة بدون أجر", "تأخير (دقيقة)", "خصم الغياب", "خصم التأخير", "اتحوّل", ...(gm ? ["مكافأة / خصم"] : [])].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y tabular-nums">
            {d.rows.map((r) => (
              <tr key={r.user_id}>
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2">{r.base ? money(r.base) : "—"}</td>
                <td className="px-3 py-2">{n(r.absent_days)}</td>
                <td className="px-3 py-2">{n(r.unpaid_days)}</td>
                <td className="px-3 py-2">{n(r.late_min)}</td>
                <td className="px-3 py-2">{money(r.absence_amount)}</td>
                <td className="px-3 py-2">{money(r.late_amount)}</td>
                <td className="px-3 py-2">{r.applied > 0 ? <span className="text-emerald-600">{money(r.applied)} ✓</span> : "—"}</td>
                {gm && (
                  <td className="px-3 py-1.5">
                    <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setBonusFor({ id: r.user_id, name: r.name })}>
                      <Gift className="size-3.5" /> مكافأة / خصم
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bonusFor && (
        <BonusDeductionDialog userId={bonusFor.id} name={bonusFor.name} {...(d.approved ? {} : { startMonth: `${month}-01` })} onClose={() => setBonusFor(null)} />
      )}
    </section>
  );
}

/* ───────────────────────── settings ───────────────────────── */
function Settings() {
  const qc = useQueryClient();
  const cfg = useQuery(configQuery);
  const refresh = () => void qc.invalidateQueries({ queryKey: hrKeys.all });
  const [busy, setBusy] = useState(false);
  const [loc, setLoc] = useState({ name: "مقر الشركة", link: "", radius: "150" });
  const [hol, setHol] = useState({ day: "", name: "" });
  const [s, setS] = useState<{ work_start: string; work_end: string; grace_min: string; max_accuracy_m: string; weekend: number[]; payroll_days: string; absence_days: string; late_mode: "minutes" | "off" } | null>(null);
  if (cfg.error) return <ErrorBox error={cfg.error} />;
  if (!cfg.data) return <Loading label="جارٍ التحميل" />;
  const st = s ?? { work_start: hhmm(cfg.data.settings.work_start), work_end: hhmm(cfg.data.settings.work_end), grace_min: String(cfg.data.settings.grace_min), max_accuracy_m: String(cfg.data.settings.max_accuracy_m), weekend: cfg.data.settings.weekend_days, payroll_days: String(cfg.data.settings.payroll_days), absence_days: String(cfg.data.settings.absence_days), late_mode: cfg.data.settings.late_mode };
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الحفظ"); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="vx-card space-y-3 rounded-2xl border p-4">
        <h3 className="font-display text-base font-semibold">الدوام</h3>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label>بداية الدوام</Label><Input type="time" value={st.work_start} onChange={(e) => setS({ ...st, work_start: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>نهاية الدوام</Label><Input type="time" value={st.work_end} onChange={(e) => setS({ ...st, work_end: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>سماح التأخير (دقيقة)</Label><Input inputMode="numeric" value={st.grace_min} onChange={(e) => setS({ ...st, grace_min: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>أقصى خطأ للـ GPS (متر)</Label><Input inputMode="numeric" value={st.max_accuracy_m} onChange={(e) => setS({ ...st, max_accuracy_m: e.target.value })} /></div>
        </div>
        <div className="space-y-1.5">
          <Label>أيام الراحة الأسبوعية</Label>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_NAMES.map(([d, name]) => (
              <button key={d} type="button" aria-pressed={st.weekend.includes(d)} onClick={() => setS({ ...st, weekend: st.weekend.includes(d) ? st.weekend.filter((x) => x !== d) : [...st.weekend, d] })}
                className={cn("rounded-full border px-3 py-1 text-xs", st.weekend.includes(d) ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>{name}</button>
            ))}
          </div>
        </div>
        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-medium">قاعدة الخصم في المرتبات</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>أيام الشهر للقسمة</Label><Input inputMode="numeric" value={st.payroll_days} onChange={(e) => setS({ ...st, payroll_days: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>خصم يوم الغياب (أيام)</Label><Input inputMode="decimal" value={st.absence_days} onChange={(e) => setS({ ...st, absence_days: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label>التأخير</Label>
            <NativeSelect value={st.late_mode} onChange={(e) => setS({ ...st, late_mode: e.target.value as "minutes" | "off" })}>
              <option value="minutes">يتخصم بالدقيقة</option><option value="off">من غير خصم (تقرير بس)</option>
            </NativeSelect></div>
          <p className="text-xs text-muted-foreground">يوم الغياب = المرتب الأساسي ÷ أيام الشهر × عدد الأيام. التأخير = دقائقه × (يوم ÷ دقائق الدوام).</p>
        </div>
        <Button disabled={busy} onClick={() => void run(() => saveConfig({ settings: { work_start: st.work_start, work_end: st.work_end, grace_min: Number(st.grace_min), max_accuracy_m: Number(st.max_accuracy_m), weekend_days: st.weekend, payroll_days: Number(st.payroll_days), absence_days: Number(st.absence_days), late_mode: st.late_mode } }), "اتحفظ الدوام")}><Save className="size-4" />حفظ الدوام</Button>
      </section>

      <section className="vx-card space-y-3 rounded-2xl border p-4">
        <h3 className="flex items-center gap-2 font-display text-base font-semibold"><MapPin className="size-4" />مواقع الشركة (حضور وانصراف)</h3>
        <ul className="divide-y text-sm">
          {cfg.data.locations.length === 0 && <li className="py-3 text-muted-foreground">لسه ما اتضافش موقع. من غيره محدش يقدر يسجّل حضور.</li>}
          {cfg.data.locations.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 py-2">
              <b>{l.name}</b>
              <span className="text-xs text-muted-foreground" dir="ltr">{l.lat.toFixed(5)}, {l.lng.toFixed(5)}</span>
              <span className="text-xs">نصف القطر {n(l.radius_m)} م</span>
              <a className="text-xs text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${l.lat},${l.lng}`}>الخريطة</a>
              <Button size="sm" variant="ghost" className="ms-auto" disabled={busy} onClick={() => void run(() => saveConfig({ location: { id: l.id, is_active: !l.is_active } }), l.is_active ? "اتوقف" : "اتفعّل")}>{l.is_active ? "إيقاف" : "تفعيل"}</Button>
            </li>
          ))}
        </ul>
        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-xs text-muted-foreground">أضف موقع: الصق إحداثيات (مثلًا 30.0444, 31.2357) أو رابط خرائط جوجل الطويل، أو اضغط «موقعي الحالي» وانت في الشركة.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input placeholder="الاسم" value={loc.name} onChange={(e) => setLoc({ ...loc, name: e.target.value })} />
            <Input placeholder="إحداثيات أو رابط" dir="ltr" value={loc.link} onChange={(e) => setLoc({ ...loc, link: e.target.value })} />
            <Input placeholder="نصف القطر (متر)" inputMode="numeric" value={loc.radius} onChange={(e) => setLoc({ ...loc, radius: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { const p = await currentPosition(); setLoc((x) => ({ ...x, link: `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}` })); }, "اتحدد موقعك — اضغط «إضافة»")}>موقعي الحالي</Button>
            <Button size="sm" disabled={busy} onClick={() => { const p = parseLocation(loc.link); if (!p) { toast.error("مقدرتش أقرا الإحداثيات. الصق lat, lng أو رابط خرائط طويل"); return; } void run(() => saveConfig({ location: { name: loc.name, lat: p.lat, lng: p.lng, radius_m: Number(loc.radius) || 150 } }), "اتضاف الموقع"); }}><Plus className="size-4" />إضافة</Button>
          </div>
        </div>
      </section>

      <section className="vx-card space-y-3 rounded-2xl border p-4 lg:col-span-2">
        <h3 className="font-display text-base font-semibold">العطلات الرسمية</h3>
        <div className="flex flex-wrap gap-2">
          {cfg.data.holidays.map((h) => (
            <span key={h.day} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs">
              {dateAr(h.day)} · {h.name}
              <button type="button" aria-label="شيل" className="text-muted-foreground hover:text-bad" onClick={() => void run(() => saveConfig({ holiday: { day: h.day, remove: true } }), "اتشالت")}><X className="size-3" /></button>
            </span>
          ))}
          {cfg.data.holidays.length === 0 && <span className="text-sm text-muted-foreground">مفيش عطلات مسجّلة.</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input type="date" className="w-40" value={hol.day} onChange={(e) => setHol({ ...hol, day: e.target.value })} />
          <Input placeholder="اسم العطلة" className="w-56" value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} />
          <Button size="sm" disabled={busy || !hol.day || !hol.name.trim()} onClick={() => void run(async () => { await saveConfig({ holiday: { day: hol.day, name: hol.name.trim() } }); setHol({ day: "", name: "" }); }, "اتضافت")}><Plus className="size-4" />إضافة</Button>
        </div>
      </section>
    </div>
  );
}
