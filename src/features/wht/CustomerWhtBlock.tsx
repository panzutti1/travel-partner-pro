// «الخصم 3%» on the customer's page (owner 2026-12-05: «زي المورد بس fit على العملاء»). The customer withholds the tax
// from US and sends US the notice — we never issue one: figures, «العميل ده بيخصم دايمًا X%», «خصم على فترة» (booked
// booking by booking with the unchanged `booking_cust_wht_apply`), every withholding with «الإشعار وصل» and its file.
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, LoaderCircle, Paperclip, Percent, Save } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { newKey } from "@/features/finance/model";
import { egp, slashDate } from "./model";
import { whtKeys } from "./api";
import { RangePick, presetRange } from "./SupplierWhtBlock";
import {
  CUST_RATES,
  applyCustWht,
  custNoticeUrl,
  custWhtKeys,
  custWhtPeriodPreview,
  customerWhtDetailQuery,
  periodRowOk,
  saveCustWhtSettings,
  setCustNotice,
  uploadCustNotice,
  type CustRate,
  type CustWhtPeriodRow,
  type CustomerWhtDetail,
} from "./customer";

const asRate = (n: number): CustRate => (CUST_RATES.includes(n as CustRate) ? (n as CustRate) : 3);

function SettingsRow({ party, w }: { party: string; w: CustomerWhtDetail }) {
  const qc = useQueryClient();
  const [applies, setApplies] = useState(w.settings.applies);
  const [rate, setRate] = useState<CustRate>(asRate(Number(w.settings.rate)));
  const dirty = applies !== w.settings.applies || rate !== asRate(Number(w.settings.rate));
  const save = useMutation({
    mutationFn: () => saveCustWhtSettings(party, applies, rate),
    onSuccess: async () => {
      toast.success("اتحفظ");
      await qc.invalidateQueries({ queryKey: custWhtKeys.customer(party) });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/30 p-3 text-sm">
      <label className="flex items-center gap-2">
        <Switch
          checked={applies}
          onCheckedChange={setApplies}
          aria-label="العميل ده بيخصم دايمًا"
        />
        العميل ده بيخصم ضريبة من المنبع دايمًا
      </label>
      <div className="flex items-center gap-1">
        {CUST_RATES.map((r) => (
          <Button
            key={r}
            type="button"
            size="sm"
            variant={rate === r ? "default" : "outline"}
            className="h-7 px-2.5"
            onClick={() => setRate(r)}
          >
            {r}%
          </Button>
        ))}
      </div>
      <span className="text-xs text-muted-foreground">
        لما تسجّل دفعة منه، خانة «العميل خصم ضريبة» بتتعلّم لوحدها بالنسبة دي.
      </span>
      {dirty && (
        <Button
          size="sm"
          className="ms-auto h-8"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          <Save className="size-4" /> احفظ
        </Button>
      )}
    </div>
  );
}

/** «خصم على فترة»: the customer withheld on several bookings at once — picked, then booked one by one. */
function PeriodDialog({
  party,
  rate0,
  onClose,
}: {
  party: string;
  rate0: CustRate;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [[from, to], setRange] = useState(() => presetRange("month"));
  const [rate, setRate] = useState<CustRate>(rate0);
  const [rows, setRows] = useState<CustWhtPeriodRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => new Map<string, string>());
  const load = async () => {
    setBusy(true);
    try {
      const r = await custWhtPeriodPreview(party, from, to);
      setRows(r);
      setPicked(new Set(r.filter((x) => periodRowOk(x, rate)).map((x) => x.reservation_id)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر التحميل");
    } finally {
      setBusy(false);
    }
  };
  const tax = (r: CustWhtPeriodRow) => Number(r.quote?.[String(rate) as "3"] ?? 0);
  const chosen = (rows ?? []).filter((r) => picked.has(r.reservation_id) && periodRowOk(r, rate));
  const total = chosen.reduce((s, r) => s + tax(r), 0);
  const apply = async () => {
    setBusy(true);
    let ok = 0;
    let again = 0;
    const failed: string[] = [];
    for (const r of chosen) {
      // one key per booking for this dialog: a second click never books it twice
      let k = keys.get(r.reservation_id);
      if (!k) {
        k = newKey();
        keys.set(r.reservation_id, k);
      }
      try {
        const res = await applyCustWht(k, r.reservation_id, rate);
        if (res.duplicate) again++;
        else ok++;
      } catch (e) {
        failed.push(`${r.ref}: ${e instanceof Error ? e.message : ""}`);
      }
    }
    setBusy(false);
    await qc.invalidateQueries({ queryKey: whtKeys.all });
    void qc.invalidateQueries({ queryKey: ["hb"] });
    if (ok) toast.success(`اتسجل الخصم على ${ok} حجز`);
    if (again) toast.message(`${again} حجز كان اتسجل قبل كده`);
    if (failed.length) {
      toast.error(failed.join("\n"), { duration: 12000 });
      // what was booked leaves the list; only the refused ones stay to fix
      await load();
    } else onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>العميل خصم {rate}% على فترة</DialogTitle>
          <DialogDescription>
            اختار الفترة (بأول يوم في الخدمة)، وعلّم الحجوزات اللي العميل خصم عليها. كل حجز بيتسجل
            لوحده، والخصم بيقفل جزء من اللي عليه.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <RangePick from={from} to={to} onChange={(f, t) => setRange([f, t])} />
          <div className="flex flex-wrap items-center gap-2">
            {CUST_RATES.map((r) => (
              <Button
                key={r}
                type="button"
                size="sm"
                variant={rate === r ? "default" : "outline"}
                className="h-7 px-2.5"
                onClick={() => setRate(r)}
              >
                {r}%
              </Button>
            ))}
            <Button
              size="sm"
              variant="outline"
              className="ms-auto"
              disabled={busy}
              onClick={() => void load()}
            >
              هات حجوزات الفترة
            </Button>
          </div>
          {rows && rows.length === 0 && (
            <p className="text-sm text-muted-foreground">مفيش حجوزات بالجنيه في الفترة دي.</p>
          )}
          {rows && rows.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs">
                  <tr>
                    <th className="p-2" />
                    <th className="p-2 text-start">الحجز</th>
                    <th className="p-2">البداية</th>
                    <th className="p-2">التعامل</th>
                    <th className="p-2">عليه</th>
                    <th className="p-2">الخصم</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const ok = periodRowOk(r, rate);
                    return (
                      <tr
                        key={r.reservation_id}
                        className={`border-t ${ok ? "" : "text-muted-foreground"}`}
                      >
                        <td className="p-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`خصم على ${r.ref}`}
                            disabled={!ok}
                            checked={ok && picked.has(r.reservation_id)}
                            onChange={(e) =>
                              setPicked((s) => {
                                const n = new Set(s);
                                if (e.target.checked) n.add(r.reservation_id);
                                else n.delete(r.reservation_id);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td className="p-2" dir="ltr">
                          {r.ref}
                        </td>
                        <td className="p-2 text-center" dir="ltr">
                          {r.start ? slashDate(r.start) : "—"}
                        </td>
                        <td className="p-2 text-center" dir="ltr">
                          {egp(Number(r.gross))}
                        </td>
                        <td className="p-2 text-center" dir="ltr">
                          {egp(Number(r.owed))}
                        </td>
                        <td className="p-2 text-center">
                          {ok ? (
                            <span dir="ltr">{egp(tax(r))}</span>
                          ) : (
                            <span className="text-xs">
                              {tax(r) <= 0 ? "اتخصم قبل كده" : "اللي عليه أقل من الخصم"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <span className="text-sm">
            {chosen.length} حجز · الخصم <b dir="ltr">{egp(total)}</b> ج
          </span>
          <Button disabled={busy || chosen.length === 0} onClick={() => void apply()}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            <Percent className="size-4" /> سجّل الخصم
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NoticeCell({
  party,
  e,
  canNotice,
}: {
  party: string;
  e: CustomerWhtDetail["entries"][number];
  canNotice: boolean;
}) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: custWhtKeys.customer(party) });
  const toggle = async (v: boolean) => {
    setBusy(true);
    try {
      await setCustNotice(e.id, v);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) {
      toast.error("الملف أكبر من 10 ميجا");
      return;
    }
    setBusy(true);
    try {
      await uploadCustNotice(e.id, f);
      toast.success("اترفع الإشعار");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر الرفع");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const view = async () => {
    try {
      window.open(await custNoticeUrl(e.notice_path), "_blank", "noopener");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر الفتح");
    }
  };
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <label className="flex items-center gap-1 text-xs">
        <Switch
          checked={e.notice_received}
          disabled={!canNotice || busy}
          onCheckedChange={(v) => void toggle(v)}
          aria-label={`إشعار ${e.ref} وصل`}
        />
        {e.notice_received ? "وصل" : "لسه"}
      </label>
      {e.notice_path && (
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => void view()}>
          <Paperclip className="size-3.5" /> افتح
        </Button>
      )}
      {canNotice && (
        <>
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(ev) => void upload(ev.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <FileUp className="size-3.5" /> {e.notice_path ? "غيّر" : "ارفع"}
          </Button>
        </>
      )}
    </div>
  );
}

export function CustomerWhtBlock({ party }: { party: string }) {
  const q = useQuery(customerWhtDetailQuery(party));
  const [period, setPeriod] = useState(false);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">بيحمّل…</p>;
  if (q.error) return <p className="text-sm text-muted-foreground">{(q.error as Error).message}</p>;
  const w = q.data;
  if (!w) return null;
  const year = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }).slice(0, 4);
  const waiting = w.entries.filter((e) => !e.notice_received).length;
  return (
    <div className="space-y-4">
      <SettingsRow key={JSON.stringify(w.settings)} party={party} w={w} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-lg bg-muted px-3 py-1.5">
          خصمه مننا سنة {year}: <b dir="ltr">{egp(Number(w.year_total))}</b> ج
        </span>
        <span className="rounded-lg bg-muted px-3 py-1.5">
          الإجمالي: <b dir="ltr">{egp(Number(w.total))}</b> ج من تعاملات{" "}
          <span dir="ltr">{egp(Number(w.gross))}</span>
        </span>
        <span className="rounded-lg bg-good/10 px-3 py-1.5 text-good">
          إشعارات وصلت: <b dir="ltr">{egp(Number(w.received))}</b>
        </span>
        {waiting > 0 && (
          <span className="rounded-lg bg-warn/15 px-3 py-1.5 text-warn">
            لسه مستنيين إشعار: {waiting} ({egp(Number(w.pending))} ج)
          </span>
        )}
        {w.can_apply && (
          <Button size="sm" variant="outline" className="ms-auto" onClick={() => setPeriod(true)}>
            <Percent className="size-4" /> خصم على فترة
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        ده فلوس لينا عند الضرايب (بتتخصم من ضريبتنا)، مش خسارة. الإشعار بيبعته العميل — علّم «وصل»
        وارفع صورته.
      </p>

      {w.entries.length > 0 ? (
        <div className="overflow-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs">
              <tr>
                <th className="p-2 text-start">التاريخ</th>
                <th className="p-2 text-start">الحجز</th>
                <th className="p-2">التعامل</th>
                <th className="p-2">الخصم</th>
                <th className="p-2">سجّله</th>
                <th className="p-2">الإشعار</th>
              </tr>
            </thead>
            <tbody>
              {w.entries.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="p-2" dir="ltr">
                    {slashDate(e.date)}
                  </td>
                  <td className="p-2" dir="ltr">
                    {e.ref}
                  </td>
                  <td className="p-2 text-center" dir="ltr">
                    {egp(Number(e.gross))}
                  </td>
                  <td className="p-2 text-center" dir="ltr">
                    {egp(Number(e.amount))} ({Number(e.rate)}%)
                  </td>
                  <td className="p-2 text-center text-xs">{e.by ?? "—"}</td>
                  <td className="p-2">
                    <NoticeCell party={party} e={e} canNotice={w.can_notice} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          لسه مفيش خصم متسجل على العميل ده. بيتسجل من الدفعة («العميل خصم ضريبة»)، أو من زرار
          «العميل خصم 3%» في مستندات الحجز، أو من «خصم على فترة» هنا.
        </p>
      )}
      {period && (
        <PeriodDialog
          party={party}
          rate0={asRate(Number(w.settings.rate))}
          onClose={() => setPeriod(false)}
        />
      )}
    </div>
  );
}
