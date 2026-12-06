// الموارد البشرية: قوائم استقبال / إنهاء خدمة الموظف + تقييم الأداء الدوري.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Plus, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import {
  beginProcess,
  configQuery,
  cyclesQuery,
  employeesQuery,
  hrKeys,
  processesQuery,
  reviewsQuery,
  saveCycle,
  saveReview,
  saveTemplate,
  setTask,
  tasksQuery,
} from "./api";
import { PROCESS_LABEL, REVIEW_CRITERIA, type ProcessKind, type ProcessRow, type ReviewRow } from "./model";

const n = (v: number) => v.toLocaleString("ar-EG");

function Bar({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", pct === 100 ? "bg-emerald-500" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{n(done)}/{n(total)}</span>
    </div>
  );
}

/* ───────────────────────── onboarding / offboarding ───────────────────────── */
export function ProcessesTab() {
  const qc = useQueryClient();
  const procs = useQuery(processesQuery);
  const emps = useQuery(employeesQuery);
  const cfg = useQuery(configQuery);
  const [open, setOpen] = useState<ProcessRow | null>(null);
  const [pick, setPick] = useState({ user: "", kind: "onboarding" as ProcessKind });
  const [busy, setBusy] = useState(false);
  const [tpl, setTpl] = useState({ kind: "onboarding" as ProcessKind, title: "" });
  const refresh = () => void qc.invalidateQueries({ queryKey: hrKeys.all });
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر التنفيذ"); } finally { setBusy(false); }
  };
  if (procs.error) return <ErrorBox error={procs.error} />;
  if (!procs.data) return <Loading label="جارٍ التحميل" />;
  const rows = procs.data;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        قايمة الاستقبال بتبدأ لوحدها مع كل موظف جديد، وقايمة إنهاء الخدمة بتبدأ لوحدها لما تغيّر حالة الموظف لـ «منتهي الخدمة». البنود اللي عليها <Wand2 className="inline size-3.5" /> بتتعلّم لوحدها من بيانات النظام.
      </p>
      {(["onboarding", "offboarding"] as const).map((k) => {
        const list = rows.filter((r) => r.kind === k);
        return (
          <section key={k} className="space-y-2">
            <h3 className="font-display text-base font-semibold">{PROCESS_LABEL[k]} <span className="text-xs font-normal text-muted-foreground">({n(list.length)})</span></h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((r) => (
                <button key={r.user_id + r.kind} type="button" onClick={() => setOpen(r)} className="vx-card space-y-2 rounded-2xl border p-4 text-start transition-shadow hover:shadow-lg">
                  <span className="flex items-center gap-3">
                    <PersonAvatar name={r.name} size={36} />
                    <span className="min-w-0"><b className="block truncate">{r.name}</b><span className="block truncate text-xs text-muted-foreground">{r.job_title || "—"}</span></span>
                  </span>
                  <Bar done={r.done} total={r.total} />
                </button>
              ))}
              {list.length === 0 && <p className="text-sm text-muted-foreground">مفيش قوائم شغّالة.</p>}
            </div>
          </section>
        );
      })}

      <section className="vx-card space-y-2 rounded-2xl border p-4">
        <h3 className="font-display text-base font-semibold">ابدأ قايمة لموظف</h3>
        <div className="flex flex-wrap gap-2">
          <NativeSelect className="w-56" value={pick.user} onChange={(e) => setPick({ ...pick, user: e.target.value })}>
            <option value="">— اختار الموظف —</option>
            {(emps.data ?? []).map((e) => <option key={e.user_id} value={e.user_id}>{e.name}</option>)}
          </NativeSelect>
          <NativeSelect className="w-44" value={pick.kind} onChange={(e) => setPick({ ...pick, kind: e.target.value as ProcessKind })}>
            <option value="onboarding">استقبال</option><option value="offboarding">إنهاء خدمة</option>
          </NativeSelect>
          <Button size="sm" disabled={busy || !pick.user} onClick={() => void run(async () => { const c = await beginProcess(pick.user, pick.kind); if (c === 0) toast.info("القايمة موجودة بالفعل"); }, "اتبدأت القايمة")}><Plus className="size-4" />ابدأ</Button>
        </div>
      </section>

      <section className="vx-card space-y-3 rounded-2xl border p-4">
        <h3 className="font-display text-base font-semibold">بنود القوايم (تعديل القالب)</h3>
        <p className="text-xs text-muted-foreground">التعديل بيأثر على القوايم الجديدة بس. القوايم الشغّالة بتفضل زي ما هي.</p>
        {(["onboarding", "offboarding"] as const).map((k) => (
          <div key={k} className="space-y-1">
            <b className="text-sm">{PROCESS_LABEL[k]}</b>
            <ul className="divide-y rounded-xl border">
              {(cfg.data?.templates ?? []).filter((t) => t.kind === k).map((t) => (
                <li key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  <span className={cn("flex-1", !t.is_active && "text-muted-foreground line-through")}>{t.title}{t.auto_key && <Wand2 className="ms-1.5 inline size-3.5 text-primary" />}</span>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => saveTemplate({ id: t.id, is_active: !t.is_active }), t.is_active ? "اتوقف البند" : "اتفعّل البند")}>{t.is_active ? "إيقاف" : "تفعيل"}</Button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <NativeSelect className="w-40" value={tpl.kind} onChange={(e) => setTpl({ ...tpl, kind: e.target.value as ProcessKind })}>
            <option value="onboarding">استقبال</option><option value="offboarding">إنهاء خدمة</option>
          </NativeSelect>
          <Input className="w-64" placeholder="بند جديد" value={tpl.title} onChange={(e) => setTpl({ ...tpl, title: e.target.value })} />
          <Button size="sm" disabled={busy || !tpl.title.trim()} onClick={() => void run(async () => { await saveTemplate({ kind: tpl.kind, title: tpl.title.trim() }); setTpl({ ...tpl, title: "" }); }, "اتضاف البند")}><Plus className="size-4" />إضافة</Button>
        </div>
      </section>

      {open && <ChecklistDialog row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ChecklistDialog({ row, onClose }: { row: ProcessRow; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery(tasksQuery(row.user_id));
  const [busy, setBusy] = useState<string | null>(null);
  const tasks = (q.data ?? []).filter((t) => t.kind === row.kind);
  const done = tasks.filter((t) => t.done).length;
  const toggle = async (id: string, value: boolean) => {
    setBusy(id);
    try {
      await setTask(id, value);
      await qc.invalidateQueries({ queryKey: hrKeys.all });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(null);
    }
  };
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={`${PROCESS_LABEL[row.kind]} — ${row.name}`} description={row.job_title ?? ""} submitLabel="تمام" onSubmit={onClose}>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <Loading label="جارٍ التحميل" /> : (
        <div className="space-y-3">
          <Bar done={done} total={tasks.length} />
          <ul className="divide-y rounded-xl border">
            {tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <button
                  type="button"
                  disabled={busy === t.id || (t.auto && t.done)}
                  aria-label={t.done ? "إلغاء العلامة" : "تعليم كمنجز"}
                  onClick={() => void toggle(t.id, !t.done)}
                  className={cn("grid size-6 shrink-0 place-items-center rounded-md border", t.done ? "border-emerald-500 bg-emerald-500 text-white" : "hover:bg-muted")}
                >
                  {t.done && <Check className="size-4" />}
                </button>
                <span className={cn("flex-1", t.done && "text-muted-foreground line-through")}>{t.title}{t.auto && <Wand2 className="ms-1.5 inline size-3.5 text-primary" />}</span>
                {t.done_at && <span className="text-xs text-muted-foreground">{dateAr(t.done_at.slice(0, 10))}</span>}
              </li>
            ))}
            {tasks.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">مفيش بنود.</li>}
          </ul>
        </div>
      )}
    </FormDialog>
  );
}

/* ───────────────────────── performance reviews ───────────────────────── */
const SCORE_WORD = ["", "ضعيف", "مقبول", "جيد", "جيد جدًا", "ممتاز"];

export function ReviewsTab({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const cycles = useQuery(cyclesQuery);
  const [sel, setSel] = useState("");
  const [edit, setEdit] = useState<ReviewRow | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const cycleId = sel || cycles.data?.[0]?.id || "";
  const cycle = cycles.data?.find((c) => c.id === cycleId);
  const list = useQuery({ ...reviewsQuery(cycleId), enabled: !!cycleId });
  if (cycles.error) return <ErrorBox error={cycles.error} />;
  if (!cycles.data) return <Loading label="جارٍ التحميل" />;
  const refresh = () => void qc.invalidateQueries({ queryKey: hrKeys.all });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {cycles.data.length > 0 && (
          <NativeSelect className="w-64" value={cycleId} onChange={(e) => setSel(e.target.value)}>
            {cycles.data.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status === "closed" ? " (مقفولة)" : ""}</option>)}
          </NativeSelect>
        )}
        {cycle && <span className="text-xs text-muted-foreground">من {dateAr(cycle.period_from)} إلى {dateAr(cycle.period_to)}</span>}
        {admin && <Button size="sm" variant="outline" className="ms-auto" onClick={() => setNewOpen(true)}><Plus className="size-4" />دورة جديدة</Button>}
        {admin && cycle && (
          <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
            setBusy(true);
            try { await saveCycle({ id: cycle.id, name: cycle.name, from: cycle.period_from, to: cycle.period_to, status: cycle.status === "open" ? "closed" : "open" }); toast.success(cycle.status === "open" ? "اتقفلت الدورة" : "اتفتحت الدورة"); refresh(); }
            catch (e) { toast.error(e instanceof Error ? e.message : "تعذر التنفيذ"); } finally { setBusy(false); }
          }}>{cycle.status === "open" ? "قفل الدورة" : "فتح الدورة"}</Button>
        )}
      </div>
      {cycles.data.length === 0 && <p className="text-sm text-muted-foreground">{admin ? "ابدأ أول دورة تقييم من «دورة جديدة»." : "مفيش دورات تقييم لسه."}</p>}
      {list.error ? <ErrorBox error={list.error} /> : cycleId && !list.data ? <Loading label="جارٍ التحميل" /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(list.data ?? []).map((r) => (
            <div key={r.user_id} className="vx-card space-y-2 rounded-2xl border p-4">
              <div className="flex items-center gap-3">
                <PersonAvatar name={r.name} size={36} />
                <span className="min-w-0 flex-1"><b className="block truncate">{r.name}</b><span className="block truncate text-xs text-muted-foreground">{r.job_title || "—"}</span></span>
                {r.review?.overall != null && <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-sm font-semibold">{n(Number(r.review.overall))} / ٥</span>}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                <span>الحضور: {(r.review?.attendance_rate ?? r.auto.attendance_rate) != null ? `${n(Number(r.review?.attendance_rate ?? r.auto.attendance_rate))}٪` : "—"}</span>
                <span>مؤشرات الأداء: {(r.review?.kpi_score ?? r.auto.kpi_score) != null ? n(Math.round(Number(r.review?.kpi_score ?? r.auto.kpi_score))) : "—"}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", r.review?.status === "submitted" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
                  {r.review?.status === "submitted" ? "اتسلّم" : r.review ? "مسودة" : "لسه"}
                </span>
                <Button size="sm" variant={r.can_edit ? "default" : "outline"} className="ms-auto" onClick={() => setEdit(r)}>{r.can_edit ? (r.review?.status === "submitted" ? "تعديل" : "قيّم") : "عرض"}</Button>
              </div>
            </div>
          ))}
          {cycleId && list.data?.length === 0 && <p className="text-sm text-muted-foreground">مفيش حد تقيّمه في الدورة دي.</p>}
        </div>
      )}
      {newOpen && <CycleDialog onClose={() => setNewOpen(false)} onDone={(id) => { setSel(id); refresh(); }} />}
      {edit && cycle && <ReviewDialog cycleId={cycle.id} row={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CycleDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const today = todayCairo();
  const [f, setF] = useState({ name: "", from: `${today.slice(0, 7)}-01`, to: today });
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog open onOpenChange={(o) => !o && !busy && onClose()} title="دورة تقييم جديدة" submitLabel="إنشاء" busy={busy}
      onSubmit={async () => {
        if (!f.name.trim()) { toast.error("اكتب اسم الدورة"); return; }
        setBusy(true);
        try { const id = await saveCycle({ name: f.name.trim(), from: f.from, to: f.to }); toast.success("اتعملت الدورة"); onDone(id); onClose(); }
        catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الحفظ"); } finally { setBusy(false); }
      }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label>اسم الدورة</Label><Input placeholder="مثلًا: تقييم الربع الرابع 2026" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="space-y-1.5"><Label>من</Label><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
        <div className="space-y-1.5"><Label>إلى</Label><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">نسبة الحضور ودرجة مؤشرات الأداء بيتسجلوا لوحدهم من بيانات النظام لحظة تسليم التقييم.</p>
    </FormDialog>
  );
}

function ReviewDialog({ cycleId, row, onClose }: { cycleId: string; row: ReviewRow; onClose: () => void }) {
  const qc = useQueryClient();
  const rv = row.review;
  const [scores, setScores] = useState<Record<string, number>>(rv?.scores ?? {});
  const [txt, setTxt] = useState({ comment: rv?.comment ?? "", strengths: rv?.strengths ?? "", improve: rv?.improve ?? "" });
  const [busy, setBusy] = useState(false);
  const ro = !row.can_edit;
  const save = async (submit: boolean) => {
    if (submit && REVIEW_CRITERIA.some(([k]) => !scores[k])) { toast.error("قيّم كل البنود قبل التسليم"); return; }
    setBusy(true);
    try {
      await saveReview({ cycle: cycleId, user: row.user_id, scores, ...txt, submit });
      toast.success(submit ? "اتسلّم التقييم" : "اتحفظت المسودة");
      void qc.invalidateQueries({ queryKey: hrKeys.all });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormDialog open wide onOpenChange={(o) => !o && !busy && onClose()} title={`تقييم ${row.name}`} description={row.job_title ?? ""} submitLabel={ro ? "تمام" : "تسليم التقييم"} busy={busy}
      onSubmit={() => (ro ? onClose() : void save(true))}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl border p-2.5"><span className="block text-xs text-muted-foreground">نسبة الحضور</span><b>{(rv?.attendance_rate ?? row.auto.attendance_rate) != null ? `${n(Number(rv?.attendance_rate ?? row.auto.attendance_rate))}٪` : "—"}</b></div>
          <div className="rounded-xl border p-2.5"><span className="block text-xs text-muted-foreground">درجة مؤشرات الأداء</span><b>{(rv?.kpi_score ?? row.auto.kpi_score) != null ? n(Math.round(Number(rv?.kpi_score ?? row.auto.kpi_score))) : "—"}</b></div>
        </div>
        <ul className="space-y-2">
          {REVIEW_CRITERIA.map(([k, label]) => (
            <li key={k} className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-sm">{label}</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((v) => (
                  <button key={v} type="button" disabled={ro} title={SCORE_WORD[v]} onClick={() => setScores({ ...scores, [k]: v })}
                    className={cn("size-8 rounded-md border text-sm font-medium", scores[k] === v ? "border-primary bg-primary-solid text-primary-foreground" : "hover:bg-muted", ro && "cursor-default opacity-80")}>
                    {n(v)}
                  </button>
                ))}
              </div>
              {scores[k] ? <span className="text-xs text-muted-foreground">{SCORE_WORD[scores[k]]}</span> : null}
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>نقاط القوة</Label><Textarea rows={2} disabled={ro} value={txt.strengths} onChange={(e) => setTxt({ ...txt, strengths: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>محتاج يتحسن في</Label><Textarea rows={2} disabled={ro} value={txt.improve} onChange={(e) => setTxt({ ...txt, improve: e.target.value })} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label>ملاحظات</Label><Textarea rows={2} disabled={ro} value={txt.comment} onChange={(e) => setTxt({ ...txt, comment: e.target.value })} /></div>
        </div>
        {!ro && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void save(false)}>حفظ كمسودة</Button>}
      </div>
    </FormDialog>
  );
}
