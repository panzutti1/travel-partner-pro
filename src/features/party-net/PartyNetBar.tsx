// One account for a party that is customer AND supplier (owner's decisions 2026-11-22: «يكون ليهم profile واحد …
// يتحسب ويتخصم اللي علينا واللي لينا ويطلع رقم … وكشف حساب واحد»). Sits on top of both its customer and its supplier
// page: switch كعميل / كمورد (same account, two views), the net per currency, «اعمل مقاصة» and the one statement.
// Finance and the GM only (the net reveals supplier costs); nothing here changes the books except the netting.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, FileText, LoaderCircle, Scale, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatMoney } from "@/features/operations/model";
import { newKey, parseAmount } from "@/features/finance/model";
import { DecorArt } from "@/features/customers/ProfileArt";
import {
  offsetRoomsQuery,
  partyNetKeys,
  partyNetQuery,
  partyOffset,
  type NetCurrency,
  type OffsetRoom,
} from "./api";
import { netLines, netSide, shownNet } from "./model";
import { CombinedStatementDialog } from "./CombinedStatement";

export function useCanSeeNet() {
  const { allows } = useAuth();
  return (
    (allows("finance.view") || allows("transfer_requests.approve")) && allows("supplier_costs.view")
  );
}

export function PartyNetBar({
  party,
  view,
  both,
  nav = true,
}: {
  party: string;
  view: "customer" | "supplier" | "all";
  /** the party is a customer and a supplier */
  both: boolean;
  /** the كعميل / كمورد / الكل links (off inside «الصافي والمقاصة», the switch sits by the name since 2026-12-08) */
  nav?: boolean;
}) {
  const can = useCanSeeNet();
  const q = useQuery({ ...partyNetQuery(party), enabled: both && can });
  // what can be offset, from bookings, openings and free balances both ways (owner 2026-12-06)
  const rooms = useQuery({ ...offsetRoomsQuery(party), enabled: both && can });
  const roomOf = (cur: string) => rooms.data?.get(cur)?.room ?? 0;
  const [netting, setNetting] = useState<OffsetRoom | null>(null);
  const [paper, setPaper] = useState(false);
  if (!both || !can) return null;
  const d = q.data;
  const tab = (to: "customer" | "supplier" | "all", label: string) => (
    <Link
      to={(to === "customer" ? "/customer" : to === "supplier" ? "/suppliers" : "/party") as never}
      search={{ id: party } as never}
      aria-current={view === to ? "page" : undefined}
      className={cn(
        "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
        view === to
          ? "bg-white text-[oklch(0.22_0.045_225)] shadow-sm"
          : "text-white/80 hover:bg-white/10",
      )}
    >
      {label}
    </Link>
  );
  return (
    <section
      aria-label="الحساب الموحّد"
      className="relative overflow-hidden rounded-2xl border border-white/10 bg-[oklch(0.22_0.045_225)] p-4 text-white shadow-sm print:hidden"
    >
      <DecorArt
        name="overview-teal-wave"
        className="inset-0 size-full opacity-30 mix-blend-screen"
      />
      <div className="relative flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Scale className="size-4 text-amber-300" /> حساب واحد — عميل ومورد
        </span>
        {nav && (
          <nav className="flex gap-1 rounded-xl bg-white/10 p-1" aria-label="اعرض الحساب">
            {tab("customer", "كعميل")}
            {tab("supplier", "كمورد")}
            {tab("all", "الكل")}
          </nav>
        )}
        <div className="ms-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            onClick={() => setPaper(true)}
            disabled={!d || d.currencies.length === 0}
          >
            <FileText className="size-4" /> كشف حساب موحّد
          </Button>
        </div>
      </div>

      {q.isLoading ? (
        <p className="relative mt-3 flex items-center gap-2 text-sm text-white/70">
          <LoaderCircle className="size-4 animate-spin" /> بنحسب الصافي…
        </p>
      ) : q.error ? (
        <p className="relative mt-3 text-sm text-amber-200">{(q.error as Error).message}</p>
      ) : !d || d.currencies.length === 0 ? (
        <p className="relative mt-3 text-sm text-white/80">
          مفيش فلوس مفتوحة بينا وبينه دلوقتي — الحساب خالص.
        </p>
      ) : (
        <div className="relative mt-3 grid gap-3 lg:grid-cols-2">
          {d.currencies.map((c) => {
            const side = netSide(c);
            return (
              <div key={c.currency} className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="text-xs text-white/70">
                      {side === "him"
                        ? "الصافي قبل المقاصة: هو عليه لينا"
                        : side === "us"
                          ? "الصافي قبل المقاصة: إحنا علينا له"
                          : "الصافي قبل المقاصة"}
                    </p>
                    <p
                      className={cn(
                        "font-display text-3xl font-semibold tabular-nums",
                        side === "him"
                          ? "text-amber-300"
                          : side === "us"
                            ? "text-rose-300"
                            : "text-emerald-300",
                      )}
                    >
                      {side === "even" ? "خالص" : formatMoney(Math.abs(shownNet(c)), c.currency)}
                    </p>
                  </div>
                  {d.can_net && roomOf(c.currency) > 0.005 && (
                    <Button
                      size="sm"
                      className="bg-amber-400 text-slate-950 hover:bg-amber-300"
                      onClick={() => setNetting(rooms.data?.get(c.currency) ?? null)}
                    >
                      <ArrowLeftRight className="size-4" /> اعمل مقاصة{" "}
                      {formatMoney(roomOf(c.currency), c.currency)}
                    </Button>
                  )}
                </div>
                <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                  {netLines(c).map((l) => (
                    <li
                      key={l.key}
                      className="flex justify-between gap-2 rounded-md bg-white/5 px-2 py-1"
                    >
                      <span className="text-white/80">{l.label}</span>
                      <span
                        className={cn(
                          "tabular-nums",
                          l.sign > 0 ? "text-amber-200" : "text-rose-200",
                        )}
                      >
                        {l.sign > 0 ? "+" : "−"} {formatMoney(l.amount, c.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
                {d.can_net && roomOf(c.currency) > 0.005 && (
                  <p className="mt-2 rounded-md bg-amber-400/15 px-2 py-1.5 text-xs text-amber-100 ring-1 ring-amber-300/30">
                    {(rooms.data?.get(c.currency)?.we_owe ?? 0) >
                    (rooms.data?.get(c.currency)?.he_owes ?? 0)
                      ? `علينا له أكتر من اللي عليه — قبل ما تحوّله فلوس اعمل مقاصة بـ ${formatMoney(roomOf(c.currency), c.currency)} وحوّل الباقي بس.`
                      : `عليه لينا وعلينا له — مقاصة بـ ${formatMoney(roomOf(c.currency), c.currency)} بتقفل الاتنين من غير ما فلوس تتحرك.`}
                  </p>
                )}
                {(c.sup_planned ?? 0) + (c.sup_planned_extra ?? 0) > 0.005 && (
                  <p className="mt-2 text-xs text-white/70">
                    الصافي ده محسوب بعد ما المورد يحصّل{" "}
                    {formatMoney((c.sup_planned ?? 0) + (c.sup_planned_extra ?? 0), c.currency)} من
                    العميل (بيتسجّل مع «تم التسكين / التنفيذ»). الصافي المسجّل دلوقتي{" "}
                    {formatMoney(Math.abs(c.net), c.currency)} — والمقاصة بتتم على المسجّل بس.
                  </p>
                )}
                {c.cust_pending > 0.005 && (
                  <p className="mt-2 text-xs text-white/70">
                    منها {formatMoney(c.cust_pending, c.currency)} تحويلات بعتها ومستنية تأكيد
                    الحسابات — مش محسوبة لسه. لو اتأكدت يفضل عليه{" "}
                    {formatMoney(
                      Number(c.cust_expected ?? c.cust_owes - c.cust_pending),
                      c.currency,
                    )}{" "}
                    (مؤقت، ومش بيدخل المقاصة)
                  </p>
                )}
                {Number(c.cust_fees_unapproved ?? 0) + Number(c.sup_fees_unapproved ?? 0) >
                  0.005 && (
                  <p className="mt-2 text-xs text-white/70">
                    غرامات إلغاء مسجلة ومستنية اعتماد — مش داخلة في الصافي ولا المقاصة:
                    {Number(c.cust_fees_unapproved ?? 0) > 0.005
                      ? ` عليه ${formatMoney(Number(c.cust_fees_unapproved), c.currency)}`
                      : ""}
                    {Number(c.sup_fees_unapproved ?? 0) > 0.005
                      ? ` · علينا ${formatMoney(Number(c.sup_fees_unapproved), c.currency)}`
                      : ""}
                  </p>
                )}
                {c.our_insurance > 0.005 && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-white/70">
                    <ShieldCheck className="size-3.5" /> تأميننا عنده{" "}
                    {formatMoney(c.our_insurance, c.currency)} — مش داخل في الصافي
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {netting && d && (
        <NetDialog party={party} name={d.party.name} c={netting} onClose={() => setNetting(null)} />
      )}
      {paper && d && <CombinedStatementDialog net={d} onClose={() => setPaper(false)} />}
    </section>
  );
}

const ROOM_PARTS: { key: keyof OffsetRoom; label: string }[] = [
  { key: "cust_bookings", label: "على حجوزاته كعميل" },
  { key: "cust_opening", label: "رصيد افتتاحي / إضافات عليه" },
  { key: "our_balance", label: "رصيدنا عنده كمورد" },
];
const ROOM_PARTS_WE: { key: keyof OffsetRoom; label: string }[] = [
  { key: "sup_bookings", label: "على حجوزاتنا معاه كمورد" },
  { key: "sup_opening", label: "رصيد افتتاحي / إضافات لينا عنده" },
  { key: "cust_credit", label: "رصيده عندنا كعميل" },
];

/**
 * «اعمل مقاصة» (owner 2026-12-06, «وسّعها»): any amount he owes us — on his bookings, his opening, or our balance
 * with him — against any amount we owe him — on our bookings, our opening, or his balance with us
 * (`party_offset`, reason required). No money moves; everything goes through the internal netting account.
 */
export function NetDialog({
  party,
  name,
  c,
  onClose,
}: {
  party: string;
  name: string;
  c: OffsetRoom;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [amount, setAmount] = useState(String(c.room));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const run = useMutation({
    mutationFn: () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (v > c.room + 0.005)
        throw new Error(`المبلغ أكبر من اللي ينفع يتقاص (${formatMoney(c.room, c.currency)})`);
      if (note.trim().length < 3) throw new Error("اكتب سبب / بيان المقاصة");
      return partyOffset(key, party, c.currency, v, note.trim());
    },
    onSuccess: (r) => {
      toast.success(`اتعملت المقاصة (${r.ref}) — اللي عليه واللي علينا اتقفلوا بالمبلغ ده`);
      void qc.invalidateQueries({ queryKey: partyNetKeys.one(party) });
      void qc.invalidateQueries({ queryKey: ["customers"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      void qc.invalidateQueries({ queryKey: ["st"] });
      void qc.invalidateQueries({ queryKey: ["hb"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذرت المقاصة"),
  });
  const parts = (list: typeof ROOM_PARTS) =>
    list
      .filter((p) => Number(c[p.key]) > 0.005)
      .map((p) => (
        <li key={p.key} className="flex justify-between gap-2">
          <span className="text-muted-foreground">{p.label}</span>
          <span className="tabular-nums">{formatMoney(Number(c[p.key]), c.currency)}</span>
        </li>
      ));
  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>مقاصة — {name}</DialogTitle>
        <DialogDescription>
          المقاصة بتقفل اللي عليه لينا باللي علينا له بنفس المبلغ — من غير أي فلوس تتحرك. بتبدأ
          بالحجوزات، وبعدها الرصيد الافتتاحي، وبعدها الأرصدة.
        </DialogDescription>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg border p-2">
            <p className="mb-1 font-semibold">عليه لينا {formatMoney(c.he_owes, c.currency)}</p>
            <ul className="space-y-0.5 text-xs">{parts(ROOM_PARTS)}</ul>
          </div>
          <div className="rounded-lg border p-2">
            <p className="mb-1 font-semibold">علينا له {formatMoney(c.we_owe, c.currency)}</p>
            <ul className="space-y-0.5 text-xs">{parts(ROOM_PARTS_WE)}</ul>
          </div>
        </div>
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">المبلغ ({c.currency})</span>
            <Input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              dir="ltr"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">السبب / البيان</span>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder="مثلًا: تسوية حساب شهر نوفمبر"
            />
          </label>
          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={run.isPending}>
              رجوع
            </Button>
            <Button onClick={() => run.mutate()} disabled={run.isPending}>
              {run.isPending && <LoaderCircle className="size-4 animate-spin" />}
              اعمل المقاصة
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «الصافي والمقاصة»: the one-account bar, now opened from a button (owner 2026-12-08: the section on top of the
 * page «عامل زحمة» — the كعميل / كمورد / الكل switch moved beside the name, `PartySideSwitch`). */
export function PartyNetButton({
  party,
  view,
  both,
}: {
  party: string;
  view: "customer" | "supplier" | "all";
  both: boolean;
}) {
  const can = useCanSeeNet();
  const [open, setOpen] = useState(false);
  if (!both || !can) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Scale className="size-4" /> الصافي والمقاصة
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
            <DialogTitle>الصافي والمقاصة — عميل ومورد</DialogTitle>
            <DialogDescription>حساب واحد: اللي عليه لينا واللي علينا له</DialogDescription>
            <PartyNetBar party={party} view={view} both nav={false} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
