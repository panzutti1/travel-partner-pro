// «الخصم 3% وإشعارات الخصم» on the supplier page (owner 2026-11-30): the supplier's setting, what was withheld,
// «طلّع إشعار» for a booking or a period, «خصم على فترة» (finance / GM) and the notices issued.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, LoaderCircle, Percent, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { newKey } from "@/features/finance/model";
import {
  getNotice,
  issueNotice,
  periodApply,
  periodPreview,
  saveWhtSettings,
  supplierWhtQuery,
  voidNotice,
  whtKeys,
  type PeriodRow,
  type SupplierWht,
} from "./api";
import { WhtNoticeDialog } from "./WhtNoticeDialog";
import {
  RATE_LABEL,
  WHT_RATES,
  egp,
  noticeData,
  periodWords,
  slashDate,
  whtCalc,
  type NoticePaperData,
  type WhtRate,
} from "./model";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
/** month / quarter / year of today, or the last 10 months (owner's example) */
export function presetRange(kind: "month" | "quarter" | "year" | "ten"): [string, string] {
  const [y, m] = today().split("-").map(Number) as [number, number];
  const iso = (yy: number, mm: number, dd: number) =>
    `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const last = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (kind === "month") return [iso(y, m, 1), iso(y, m, last(y, m))];
  if (kind === "year") return [iso(y, 1, 1), iso(y, 12, 31)];
  if (kind === "quarter") {
    const q0 = Math.floor((m - 1) / 3) * 3 + 1;
    return [iso(y, q0, 1), iso(y, q0 + 2, last(y, q0 + 2))];
  }
  const s = new Date(Date.UTC(y, m - 1 - 9, 1));
  return [iso(s.getUTCFullYear(), s.getUTCMonth() + 1, 1), iso(y, m, last(y, m))];
}

export function RangePick({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (f: string, t: string) => void;
}) {
  const presets: [string, "month" | "quarter" | "year" | "ten"][] = [
    ["الشهر ده", "month"],
    ["الربع ده", "quarter"],
    ["آخر 10 شهور", "ten"],
    ["السنة دي", "year"],
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {presets.map(([label, k]) => (
          <Button
            key={k}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onChange(...presetRange(k))}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label className="text-xs">من</Label>
          <Input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} />
        </div>
        <div>
          <Label className="text-xs">إلى</Label>
          <Input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} />
        </div>
      </div>
    </div>
  );
}

function SettingsRow({ party, w }: { party: string; w: SupplierWht }) {
  const qc = useQueryClient();
  const [s, setS] = useState(w.settings);
  const dirty = JSON.stringify(s) !== JSON.stringify(w.settings);
  const save = useMutation({
    mutationFn: () => saveWhtSettings(party, s),
    onSuccess: () => {
      toast.success("اتحفظت إعدادات الخصم");
      void qc.invalidateQueries({ queryKey: whtKeys.supplier(party) });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const ro = !w.can_settings;
  return (
    <div className="grid gap-3 rounded-xl border p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <label className="flex items-center gap-2">
        <Switch
          checked={s.apply_default}
          disabled={ro}
          onCheckedChange={(v) => setS({ ...s, apply_default: v })}
        />
        <span>
          الخصم متعلّم تلقائي في طلب التحويل
          <span className="block text-xs text-muted-foreground">الموظف يقدر يشيله أو يعلّمه</span>
        </span>
      </label>
      <div>
        <Label className="text-xs">النسبة</Label>
        <select
          className="mt-1 h-9 w-full rounded-md border bg-background px-2"
          value={s.rate}
          disabled={ro}
          onChange={(e) => setS({ ...s, rate: Number(e.target.value) as WhtRate })}
        >
          {WHT_RATES.map((r) => (
            <option key={r} value={r}>
              {RATE_LABEL[r]}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2">
        <Switch
          checked={s.vat_inclusive}
          disabled={ro}
          onCheckedChange={(v) => setS({ ...s, vat_inclusive: v })}
        />
        <span>
          أسعاره شاملة القيمة المضافة 14%
          <span className="block text-xs text-muted-foreground">
            {s.vat_inclusive ? "100 ← 87.72 ← خصم 2.63" : "100 ← خصم 3.00"}
          </span>
        </span>
      </label>
      <div>
        <Label className="text-xs">الإشعار اللي بيطلبه</Label>
        <select
          className="mt-1 h-9 w-full rounded-md border bg-background px-2"
          value={s.notice_mode}
          disabled={ro}
          onChange={(e) => setS({ ...s, notice_mode: e.target.value as "booking" | "period" })}
        >
          <option value="booking">لكل حجز</option>
          <option value="period">مجمّع على فترة</option>
        </select>
      </div>
      {!ro && dirty && (
        <div className="sm:col-span-2 lg:col-span-4">
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            احفظ الإعدادات
          </Button>
        </div>
      )}
    </div>
  );
}

function IssueDialog({
  party,
  w,
  onClose,
  onIssued,
}: {
  party: string;
  w: SupplierWht;
  onClose: () => void;
  onIssued: (d: NoticePaperData) => void;
}) {
  const open = useMemo(() => w.entries.filter((e) => !e.notice_id), [w.entries]);
  const bookings = useMemo(() => {
    const m = new Map<string, { id: string; ref: string; amount: number }>();
    for (const e of open) {
      if (!e.reservation_id) continue;
      const x = m.get(e.reservation_id) ?? { id: e.reservation_id, ref: e.ref ?? "", amount: 0 };
      x.amount += Number(e.amount);
      m.set(e.reservation_id, x);
    }
    return [...m.values()];
  }, [open]);
  const [scope, setScope] = useState<"booking" | "period">(w.settings.notice_mode);
  const [res, setRes] = useState(bookings[0]?.id ?? "");
  const [[from, to], setRange] = useState(presetRange("month"));
  // by the booking's service start, not the day the tax was booked (review)
  const inRange = open.filter((e) => e.service_date >= from && e.service_date <= to);
  const sum = (scope === "booking" ? open.filter((e) => e.reservation_id === res) : inRange).reduce(
    (s, e) => s + Number(e.amount),
    0,
  );
  const qc = useQueryClient();
  const go = useMutation({
    mutationFn: () =>
      issueNotice(
        party,
        scope,
        scope === "booking" ? res : null,
        scope === "period" ? from : null,
        scope === "period" ? to : null,
      ),
    onSuccess: (n) => {
      void qc.invalidateQueries({ queryKey: whtKeys.all });
      onIssued(noticeData(n));
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-w-lg">
        <DialogHeader>
          <DialogTitle>طلّع إشعار خصم</DialogTitle>
          <DialogDescription>
            الإشعار بيتعمل من الخصم اللي اتسجل فعلًا ولسه مالوش إشعار.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={scope === "booking" ? "default" : "outline"}
              onClick={() => setScope("booking")}
            >
              لحجز
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scope === "period" ? "default" : "outline"}
              onClick={() => setScope("period")}
            >
              مجمّع على فترة
            </Button>
          </div>
          {scope === "booking" ? (
            bookings.length === 0 ? (
              <p className="text-muted-foreground">مفيش حجز عليه خصم من غير إشعار.</p>
            ) : (
              <select
                className="h-9 w-full rounded-md border bg-background px-2"
                value={res}
                onChange={(e) => setRes(e.target.value)}
              >
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.ref} — خصم {egp(b.amount)}
                  </option>
                ))}
              </select>
            )
          ) : (
            <>
              <RangePick from={from} to={to} onChange={(f, t) => setRange([f, t])} />
              <p className="text-xs text-muted-foreground">
                {periodWords(from, to)} (حسب تاريخ الخدمة) — {inRange.length} خصم من غير إشعار
              </p>
            </>
          )}
          <p className="rounded-lg bg-muted p-2">
            مبلغ الإشعار: <b dir="ltr">{egp(sum)}</b> ج
          </p>
        </div>
        <DialogFooter>
          <Button onClick={() => go.mutate()} disabled={go.isPending || sum <= 0}>
            {go.isPending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <FileText className="size-4" />
            )}
            طلّع الإشعار
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PeriodDialog({
  party,
  w,
  onClose,
}: {
  party: string;
  w: SupplierWht;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [[from, to], setRange] = useState(presetRange("month"));
  const [key] = useState(newKey);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const prev = useQuery({
    queryKey: ["wht", "period", party, from, to],
    queryFn: () => periodPreview(party, from, to),
    enabled: !!from && !!to && to >= from,
  });
  const rows = (prev.data?.rows ?? []).filter((r: PeriodRow) => r.open_gross > 0);
  const rate = prev.data?.rate ?? w.settings.rate;
  const vat = prev.data?.vat_inclusive ?? w.settings.vat_inclusive;
  const gross = Object.values(picked).reduce((s, v) => s + v, 0);
  const tax = whtCalc(gross, rate, vat);
  const allOn = rows.length > 0 && rows.every((r) => r.reservation_id in picked);
  const go = useMutation({
    mutationFn: () =>
      periodApply(
        key,
        party,
        from,
        to,
        Object.entries(picked).map(([reservation_id, g]) => ({ reservation_id, gross: g })),
      ),
    onSuccess: (r) => {
      toast.success(
        `اتسجل خصم ${egp(Number(r.amount))} ج على ${r.bookings} حجز` +
          (Number(r.balance) > 0
            ? ` — منه ${egp(Number(r.balance))} بقى رصيدنا عنده (هيتخصم من التحويلات الجاية)`
            : ""),
        { duration: 8000 },
      );
      void qc.invalidateQueries({ queryKey: whtKeys.all });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>خصم {rate}% على حجوزات فترة</DialogTitle>
          <DialogDescription>
            على الحجوزات اللي لسه ما اتخصمش عليها. اللي اتدفع كامل قبل كده، الخصم بتاعه بيبقى رصيدنا
            عنده ويتخصم من التحويلات الجاية.
          </DialogDescription>
        </DialogHeader>
        <RangePick
          from={from}
          to={to}
          onChange={(f, t) => {
            setRange([f, t]);
            setPicked({});
          }}
        />
        <div className="max-h-[45vh] overflow-auto rounded-lg border text-sm">
          {prev.isLoading ? (
            <p className="p-3 text-muted-foreground">بيحمّل…</p>
          ) : rows.length === 0 ? (
            <p className="p-3 text-muted-foreground">
              مفيش حجوزات بالجنيه في الفترة دي لسه من غير خصم.
            </p>
          ) : (
            <table className="w-full">
              <thead className="bg-muted text-xs">
                <tr>
                  <th className="p-2">
                    <input
                      type="checkbox"
                      checked={allOn}
                      onChange={(e) =>
                        setPicked(
                          e.target.checked
                            ? Object.fromEntries(rows.map((r) => [r.reservation_id, r.open_gross]))
                            : {},
                        )
                      }
                    />
                  </th>
                  <th className="p-2 text-start">الحجز</th>
                  <th className="p-2 text-start">الدخول</th>
                  <th className="p-2">التكلفة</th>
                  <th className="p-2">اتخصم عليه قبل كده</th>
                  <th className="p-2">الخصم</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.reservation_id} className="border-t">
                    <td className="p-2 text-center">
                      <input
                        type="checkbox"
                        checked={r.reservation_id in picked}
                        onChange={(e) =>
                          setPicked((p) => {
                            const n = { ...p };
                            if (e.target.checked) n[r.reservation_id] = r.open_gross;
                            else delete n[r.reservation_id];
                            return n;
                          })
                        }
                      />
                    </td>
                    <td className="p-2">
                      <span dir="ltr">{r.ref}</span>
                      <span className="block text-xs text-muted-foreground">{r.title}</span>
                    </td>
                    <td className="p-2" dir="ltr">
                      {slashDate(r.start_date)}
                    </td>
                    <td className="p-2 text-center" dir="ltr">
                      {egp(r.gross)}
                    </td>
                    <td className="p-2 text-center" dir="ltr">
                      {r.withheld_gross ? egp(r.withheld_gross) : "—"}
                    </td>
                    <td className="p-2 text-center" dir="ltr">
                      {egp(whtCalc(r.open_gross, rate, vat))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <p className="rounded-lg bg-muted p-2 text-sm">
          إجمالي التعاملات <b dir="ltr">{egp(gross)}</b> ج ← الخصم <b dir="ltr">{egp(tax)}</b> ج
          {vat ? " (على السعر من غير الـ 14%)" : ""}
        </p>
        <DialogFooter>
          <Button onClick={() => go.mutate()} disabled={go.isPending || tax <= 0}>
            {go.isPending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Percent className="size-4" />
            )}
            سجّل الخصم
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VoidDialog({ id, no, onClose }: { id: string; no: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [why, setWhy] = useState("");
  const go = useMutation({
    mutationFn: () => voidNotice(id, why),
    onSuccess: () => {
      toast.success(`اتلغى الإشعار ${no} — الخصم اللي فيه يقدر يطلع في إشعار جديد`);
      void qc.invalidateQueries({ queryKey: whtKeys.all });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-w-md">
        <DialogHeader>
          <DialogTitle>إلغاء الإشعار {no}</DialogTitle>
          <DialogDescription>
            الفلوس مش هتتغير — بس الإشعار يتلغى والخصم يرجع من غير إشعار.
          </DialogDescription>
        </DialogHeader>
        <Textarea value={why} onChange={(e) => setWhy(e.target.value)} placeholder="السبب" />
        <DialogFooter>
          <Button
            variant="destructive"
            disabled={!why.trim() || go.isPending}
            onClick={() => go.mutate()}
          >
            ألغي الإشعار
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SupplierWhtBlock({ party, phone = "" }: { party: string; phone?: string }) {
  const q = useQuery(supplierWhtQuery(party));
  const [issue, setIssue] = useState(false);
  const [period, setPeriod] = useState(false);
  const [show, setShow] = useState<NoticePaperData | null>(null);
  const [voiding, setVoiding] = useState<{ id: string; no: string } | null>(null);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">بيحمّل…</p>;
  if (q.error) return <p className="text-sm text-muted-foreground">{(q.error as Error).message}</p>;
  const w = q.data;
  if (!w) return null;
  const year = today().slice(0, 4);
  const thisYear = w.entries
    .filter((e) => e.date.startsWith(year))
    .reduce((s, e) => s + Number(e.amount), 0);
  const noNotice = w.entries.filter((e) => !e.notice_id);
  async function open(id: string) {
    try {
      setShow(noticeData(await getNotice(id)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر فتح الإشعار");
    }
  }
  return (
    <div className="space-y-4">
      <SettingsRow key={JSON.stringify(w.settings)} party={party} w={w} />
      {!w.tax_id.trim() && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          المورد ده مالوش رقم تسجيل ضريبي — الإشعار هيطلع من غيره. سجّله من «البيانات والتواصل».
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-muted px-3 py-1.5 text-sm">
          اتخصم منه سنة {year}: <b dir="ltr">{egp(thisYear)}</b> ج
        </span>
        <span className="rounded-lg bg-muted px-3 py-1.5 text-sm">
          من غير إشعار: {noNotice.length}
        </span>
        <div className="ms-auto flex flex-wrap gap-2">
          {w.can_apply && (
            <Button size="sm" variant="outline" onClick={() => setPeriod(true)}>
              <Percent className="size-4" /> خصم على فترة
            </Button>
          )}
          <Button size="sm" onClick={() => setIssue(true)} disabled={noNotice.length === 0}>
            <FileText className="size-4" /> طلّع إشعار
          </Button>
        </div>
      </div>

      {w.notices.length > 0 && (
        <div className="overflow-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs">
              <tr>
                <th className="p-2 text-start">الإشعار</th>
                <th className="p-2 text-start">عن</th>
                <th className="p-2">التعاملات</th>
                <th className="p-2">الخصم</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {w.notices.map((n) => (
                <tr
                  key={n.id}
                  className={`border-t ${n.status === "void" ? "text-muted-foreground line-through" : ""}`}
                >
                  <td className="p-2" dir="ltr">
                    {n.no}
                  </td>
                  <td className="p-2">
                    {n.scope === "booking" ? (
                      <span dir="ltr">{n.reservation_ref}</span>
                    ) : (
                      periodWords(n.date_from ?? "", n.date_to ?? "")
                    )}
                  </td>
                  <td className="p-2 text-center" dir="ltr">
                    {egp(Number(n.gross))}
                  </td>
                  <td className="p-2 text-center" dir="ltr">
                    {egp(Number(n.amount))}
                  </td>
                  <td className="p-2 text-end whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => void open(n.id)}>
                      افتح
                    </Button>
                    {w.can_void && n.status === "final" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => setVoiding({ id: n.id, no: n.no })}
                      >
                        ألغي
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {w.entries.length > 0 ? (
        <details className="rounded-xl border p-2 text-sm">
          <summary className="cursor-pointer px-1">
            كل الخصم اللي اتسجل ({w.entries.length})
          </summary>
          <table className="mt-2 w-full">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="p-1 text-start">التاريخ</th>
                <th className="p-1 text-start">الحجز</th>
                <th className="p-1">التعامل</th>
                <th className="p-1">الخصم</th>
                <th className="p-1">من</th>
                <th className="p-1">الإشعار</th>
              </tr>
            </thead>
            <tbody>
              {w.entries.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="p-1" dir="ltr">
                    {slashDate(e.date)}
                  </td>
                  <td className="p-1" dir="ltr">
                    {e.ref ?? "—"}
                  </td>
                  <td className="p-1 text-center" dir="ltr">
                    {egp(Number(e.gross))}
                  </td>
                  <td className="p-1 text-center" dir="ltr">
                    {egp(Number(e.amount))} ({Number(e.rate)}%)
                  </td>
                  <td className="p-1 text-center">
                    {e.source === "transfer"
                      ? `طلب ${e.request ?? ""}`
                      : e.source === "booking"
                        ? "مع الحجز"
                        : "خصم فترة"}
                  </td>
                  <td className="p-1 text-center" dir="ltr">
                    {e.notice ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : (
        <p className="text-sm text-muted-foreground">
          لسه مفيش خصم اتسجل على المورد ده. الخصم بيتسجل لما الحسابات تحوّل طلب متعلّم عليه «اخصم{" "}
          {w.settings.rate}%»، أو من «خصم على فترة».
        </p>
      )}

      {issue && (
        <IssueDialog
          party={party}
          w={w}
          onClose={() => setIssue(false)}
          onIssued={(d) => {
            setIssue(false);
            setShow(d);
          }}
        />
      )}
      {period && <PeriodDialog party={party} w={w} onClose={() => setPeriod(false)} />}
      {voiding && <VoidDialog id={voiding.id} no={voiding.no} onClose={() => setVoiding(null)} />}
      {show && <WhtNoticeDialog d={show} phone={phone} onClose={() => setShow(null)} />}
    </div>
  );
}
