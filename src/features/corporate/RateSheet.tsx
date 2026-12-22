// «Rate Sheet» — the spreadsheet-like editor of one hotel's corporate periods (owner 2026-12-20: «زي الإكسل بالظبط بس
// شكل حديث»). Everything is a draft until «حفظ التعديلات», which sends the whole change in ONE step (corp_sheet_save:
// all or nothing), so other periods are never lost and the site never shows an unsaved draft.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarRange,
  Copy,
  Download,
  Eye,
  FileUp,
  LoaderCircle,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { corpKeys, saveSheet } from "./api";
import {
  MEAL_PLANS,
  OCC,
  OCC_LABEL,
  addDays,
  dmy,
  duplicatePeriod,
  emptyPeriod,
  periodState,
  sheetDiff,
  sheetProblems,
  type Period,
} from "./model";
import { exportSheet, importSheet } from "./excel";

const STATE_LOOK = {
  expired: ["منتهية", "bg-muted text-muted-foreground"],
  current: ["سارية", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"],
  upcoming: ["قادمة", "bg-sky-500/15 text-sky-700 dark:text-sky-300"],
} as const;

const num = (v: string): number | null => {
  const s = v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[,\s،]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export function RateSheet({
  hotelId,
  hotelName,
  defaultMeal,
  saved,
  today,
  onDirty,
  onPreview,
  inline = false,
}: {
  hotelId: string;
  hotelName: string;
  defaultMeal: string;
  saved: readonly Period[];
  today: string;
  onDirty?: (dirty: boolean) => void;
  onPreview?: () => void;
  inline?: boolean;
}) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<Period[]>(() => saved.map((p) => ({ ...p })));
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState<number | null>(null);
  const [del, setDel] = useState<number | null>(null);
  const [showExpired, setShowExpired] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const mealsId = useId();

  // a fresh load (after saving) replaces the draft
  const savedSig = useMemo(() => JSON.stringify(saved), [saved]);
  useEffect(() => setRows(saved.map((p) => ({ ...p }))), [savedSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const diff = useMemo(() => sheetDiff(saved, rows), [saved, rows]);
  const problems = useMemo(() => sheetProblems(rows), [rows]);
  useEffect(() => onDirty?.(diff.dirty), [diff.dirty, onDirty]);
  useEffect(() => {
    if (!diff.dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [diff.dirty]);

  const set = (i: number, patch: Partial<Period>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const changed = (p: Period) => !p.id || diff.rows.includes(p);

  const addRow = (newRoom = false) => {
    const last = [...rows].sort((a, b) => (a.to || "").localeCompare(b.to || "")).at(-1);
    const from = newRoom ? last?.from || today : last?.to ? addDays(last.to, 1) : today;
    const to = newRoom && last?.to ? last.to : addDays(from, 14);
    setRows((rs) => [
      ...rs,
      {
        ...emptyPeriod(from, to),
        meal: last?.meal ?? defaultMeal,
        room: newRoom ? "" : last?.room ?? "",
        currency: last?.currency ?? "EGP",
      },
    ]);
  };

  const save = async () => {
    if (problems.size) {
      toast.error(`فيه ${problems.size} سطر محتاج تصليح قبل الحفظ`);
      return;
    }
    setBusy(true);
    try {
      const r = await saveSheet(hotelId, diff.rows, diff.archive);
      toast.success(
        `اتحفظ — ${r.saved} فترة${r.archived ? ` و${r.archived} اتشالت` : ""}${r.live ? " · ظاهرة على الموقع بآخر أسعار" : ""}`,
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: corpKeys.hotel(hotelId) }),
        qc.invalidateQueries({ queryKey: corpKeys.dashboard }),
        qc.invalidateQueries({ queryKey: corpKeys.preview(hotelId) }),
      ]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = await importSheet(f, today);
      if (!r.rows.length) {
        toast.error(r.skipped[0]?.reason ?? "مفيش سطور مفهومة في الملف");
        return;
      }
      setRows((rs) => [...rs, ...r.rows.map((p) => ({ ...p, meal: p.meal || defaultMeal }))]);
      toast.success(
        `اتضاف ${r.rows.length} فترة للشيت — راجعها واضغط «حفظ التعديلات»` +
          (r.skipped.length
            ? ` (${r.skipped.length} سطر اتساب: ${r.skipped.map((s) => `${s.line}: ${s.reason}`).join("، ")})`
            : ""),
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const view = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => showExpired || !r.to || periodState(r, today) !== "expired");
  const expiredCount = rows.filter((r) => r.to && periodState(r, today) === "expired").length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => addRow()} size="sm" disabled={busy}>
          <Plus className="size-4" /> إضافة فترة سعرية
        </Button>
        {inline && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => addRow(true)}>
            <Plus className="size-4" /> إضافة نوع غرفة
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
          <FileUp className="size-4" /> استيراد من Excel
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.csv"
          className="hidden"
          onChange={(e) => void onImport(e.target.files?.[0])}
        />
        <Button variant="outline" size="sm" onClick={() => void exportSheet(hotelName, rows)}>
          <Download className="size-4" /> تصدير Excel
        </Button>
        {expiredCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setShowExpired((v) => !v)}>
            {showExpired ? `إخفاء المنتهية (${expiredCount})` : `إظهار المنتهية (${expiredCount})`}
          </Button>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {diff.dirty && (
            <span className="text-xs font-medium text-amber-600">
              {diff.rows.length + diff.archive.length} تعديل لسه ما اتحفظش
            </span>
          )}
          {onPreview && (
            <Button
              variant="outline"
              size="sm"
              onClick={onPreview}
              disabled={diff.dirty}
              title={diff.dirty ? "احفظ الأول — المعاينة بالمحفوظ بس" : undefined}
            >
              <Eye className="size-4" /> معاينة على موقع الشركات
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={!diff.dirty || busy}
            onClick={() => setRows(saved.map((p) => ({ ...p })))}
          >
            <RotateCcw className="size-4" /> تراجع
          </Button>
          <Button size="sm" disabled={!diff.dirty || busy} onClick={() => void save()}>
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
            حفظ التعديلات
          </Button>
        </div>
      </div>

      <fieldset disabled={busy} className="min-w-0 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead>
            <tr className="bg-muted/60 text-xs text-muted-foreground">
              <th className="w-8 p-2">#</th>
              <th className="p-2 text-start">من</th>
              <th className="p-2 text-start">إلى</th>
              <th className="p-2 text-start">الغرفة</th>
              <th className="p-2 text-start">نظام الإقامة</th>
              {OCC.map((k) => (
                <th key={k} className="w-[92px] p-2 text-center font-semibold text-foreground">
                  {OCC_LABEL[k]}
                </th>
              ))}
              <th className="p-2 text-start">ملاحظات</th>
              <th className="w-[118px] p-2">إجراء</th>
            </tr>
          </thead>
          <tbody>
            {view.map(({ r, i }) => {
              const st = r.from && r.to ? periodState(r, today) : null;
              const err = problems.get(i);
              const extras =
                [r.child_policy, r.extra_charges].filter(Boolean).length +
                (r.weekend != null ? 1 : 0) +
                (r.holiday != null ? 1 : 0);
              return (
                <tr
                  key={r.id ?? `new-${i}`}
                  className={cn(
                    "border-t align-top",
                    st === "expired" && "bg-muted/40 text-muted-foreground",
                    changed(r) && "bg-amber-50/60 dark:bg-amber-500/5",
                    err && "bg-red-50/70 dark:bg-red-500/10",
                  )}
                >
                  <td className="p-1.5 text-center text-xs">
                    {i + 1}
                    {st && (
                      <span
                        className={cn(
                          "mt-1 block rounded px-1 text-[10px] font-medium",
                          STATE_LOOK[st][1],
                        )}
                      >
                        {STATE_LOOK[st][0]}
                      </span>
                    )}
                  </td>
                  <td className="p-1.5">
                    <Input
                      type="date"
                      aria-label={`من — سطر ${i + 1}`}
                      value={r.from}
                      onChange={(e) => set(i, { from: e.target.value })}
                      className="h-8 w-[140px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <Input
                      type="date"
                      aria-label={`إلى — سطر ${i + 1}`}
                      value={r.to}
                      min={r.from || undefined}
                      onChange={(e) => set(i, { to: e.target.value })}
                      className="h-8 w-[140px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <Input
                      value={r.room}
                      placeholder="Standard"
                      aria-label={`الغرفة — سطر ${i + 1}`}
                      onChange={(e) => set(i, { room: e.target.value })}
                      className="h-8 w-[120px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <Input
                      list={mealsId}
                      value={r.meal}
                      aria-label={`نظام الإقامة — سطر ${i + 1}`}
                      onChange={(e) => set(i, { meal: e.target.value })}
                      className="h-8 w-[150px]"
                    />
                  </td>
                  {OCC.map((k) => (
                    <td key={k} className="p-1.5">
                      <Input
                        inputMode="decimal"
                        dir="ltr"
                        aria-label={`${OCC_LABEL[k]} — سطر ${i + 1}`}
                        value={r[k] ?? ""}
                        onChange={(e) => set(i, { [k]: num(e.target.value) })}
                        className="h-8 w-[88px] text-center font-semibold tabular-nums"
                      />
                    </td>
                  ))}
                  <td className="p-1.5">
                    <Input
                      value={r.notes}
                      aria-label={`ملاحظات — سطر ${i + 1}`}
                      onChange={(e) => set(i, { notes: e.target.value })}
                      className="h-8 min-w-[160px]"
                    />
                    {err && <p className="mt-1 text-xs font-medium text-red-600">{err}</p>}
                  </td>
                  <td className="p-1.5">
                    <div className="flex items-center justify-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="relative size-8"
                        title="أطفال، إضافات، supplements، العملة"
                        onClick={() => setMore(i)}
                      >
                        <SlidersHorizontal className="size-4" />
                        {extras > 0 && (
                          <span className="absolute -end-0.5 -top-0.5 rounded-full bg-primary-solid px-1 text-[9px] text-white">
                            {extras}
                          </span>
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        title="تكرار الفترة"
                        onClick={() =>
                          setRows((rs) => [
                            ...rs.slice(0, i + 1),
                            duplicatePeriod(r),
                            ...rs.slice(i + 1),
                          ])
                        }
                      >
                        <Copy className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-red-600"
                        title="حذف"
                        onClick={() =>
                          r.id ? setDel(i) : setRows((rs) => rs.filter((_, j) => j !== i))
                        }
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!view.length && (
              <tr>
                <td colSpan={11} className="p-10 text-center text-muted-foreground">
                  <CalendarRange className="mx-auto mb-2 size-6" />
                  مفيش فترات لسه — اضغط «إضافة فترة سعرية» أو «استيراد من Excel».
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <datalist id={mealsId}>
          {MEAL_PLANS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </fieldset>
      <p className="text-xs text-muted-foreground">
        الأسعار بتتكتب زي ما هي في عقد الشركات (مستقلة عن أسعار السيستم والتكلفة). نفس الغرفة ونظام
        الإقامة مينفعش يبقى لها فترتين متداخلتين. الفترة المنتهية بتفضل هنا للأرشيف وماتظهرش على
        الموقع.
      </p>

      {more !== null && rows[more] && (
        <MoreDialog
          row={rows[more]!}
          onClose={() => setMore(null)}
          onSave={(p) => (set(more, p), setMore(null))}
        />
      )}

      <AlertDialog open={del !== null} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف الفترة؟</AlertDialogTitle>
            <AlertDialogDescription>
              {del !== null &&
                rows[del] &&
                `${dmy(rows[del]!.from)} → ${dmy(rows[del]!.to)} ${rows[del]!.room}`}{" "}
              — هتختفي من الشيت والموقع بعد «حفظ التعديلات»، وتفضل محفوظة في سجل التغييرات.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>رجوع</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => {
                const i = del!;
                setRows((rs) => rs.filter((_, j) => j !== i));
                setDel(null);
              }}
            >
              احذفها
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MoreDialog({
  row,
  onClose,
  onSave,
}: {
  row: Period;
  onClose: () => void;
  onSave: (p: Partial<Period>) => void;
}) {
  const [v, setV] = useState({
    currency: row.currency,
    weekend: row.weekend == null ? "" : String(row.weekend),
    holiday: row.holiday == null ? "" : String(row.holiday),
    child_policy: row.child_policy,
    extra_charges: row.extra_charges,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            تفاصيل الفترة {dmy(row.from)} → {dmy(row.to)}
          </DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">العملة</span>
            <Input
              dir="ltr"
              maxLength={3}
              value={v.currency}
              onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase() })}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Weekend supplement</span>
            <Input
              dir="ltr"
              inputMode="decimal"
              value={v.weekend}
              onChange={(e) => setV({ ...v, weekend: e.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Holiday supplement</span>
            <Input
              dir="ltr"
              inputMode="decimal"
              value={v.holiday}
              onChange={(e) => setV({ ...v, holiday: e.target.value })}
            />
          </label>
        </div>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">سياسة الأطفال للفترة دي</span>
          <Textarea
            rows={3}
            value={v.child_policy}
            placeholder="مثال: الطفل من 6 لـ 12 سنة 50%، أقل من 6 مجانًا (بحد أقصى طفلين)"
            onChange={(e) => setV({ ...v, child_policy: e.target.value })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">رسوم إضافية</span>
          <Textarea
            rows={2}
            value={v.extra_charges}
            placeholder="مثال: عشاء جالا 31/12 إجباري 2,500 للفرد"
            onChange={(e) => setV({ ...v, extra_charges: e.target.value })}
          />
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            onClick={() =>
              onSave({
                currency: /^[A-Z]{3}$/.test(v.currency) ? v.currency : "EGP",
                weekend: num(v.weekend),
                holiday: num(v.holiday),
                child_policy: v.child_policy.trim(),
                extra_charges: v.extra_charges.trim(),
              })
            }
          >
            تمام
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
