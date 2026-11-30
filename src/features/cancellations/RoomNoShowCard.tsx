// The general manager's side of «تسكين الغرف» (owner 2026-11-22): what the employee sent for the rooms that did not
// check in — the customer paid, the rooms that stayed, the cancelled and the postponed ones at their new price, the
// fees and what goes back or is still owed. He changes the two fees and approves (it executes at once: the rooms that
// stayed close, the postponed ones open on the same booking group, the money settles) or rejects with a reason.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { REST_WAYS } from "@/features/new-booking/payment";
import { decideRoomNoShow, manifestKeys, type RoomNoShowRequest } from "@/features/manifest/api";
import { hbKeys } from "@/features/hotel-bookings/api";

export function RoomNoShowCard({ c, onDone }: { c: RoomNoShowRequest; onDone?: () => void }) {
  const qc = useQueryClient();
  const [hotelFee, setHotelFee] = useState(String(c.hotel_fee));
  const [customerFee, setCustomerFee] = useState(String(c.customer_fee));
  const [note, setNote] = useState("");
  const [payDate, setPayDate] = useState(c.pay_date ?? "");
  const [busy, setBusy] = useState<"" | "yes" | "no">("");
  const [error, setError] = useState("");

  const cf = Number(customerFee) || 0;
  const hf = Number(hotelFee) || 0;
  const net = c.paid - c.kept_sell - cf - c.new_total;
  const owes = Math.max(0, -net);
  const back = Math.max(0, net);

  async function go(approve: boolean) {
    if (!approve && note.trim().length < 3) {
      setError("اكتب سبب الرفض");
      return;
    }
    if (approve && owes > 0.005 && !payDate) {
      setError("حدد العميل هيدفع المتبقي إمتى");
      return;
    }
    if (approve && owes > 0.005 && payDate < todayIso()) {
      setError("ميعاد الدفع لازم يكون النهارده أو بعده");
      return;
    }
    setBusy(approve ? "yes" : "no");
    setError("");
    try {
      const r = await decideRoomNoShow({
        id: c.id,
        approve,
        hotelFee: hf,
        customerFee: cf,
        note: note.trim(),
        payDate: owes > 0.005 ? payDate : null,
      });
      toast.success(
        approve
          ? `اتنفذت التسوية${r.new_bookings?.length ? ` — حجز جديد ${r.new_bookings.join("، ")}` : ""}`
          : "اترفض الطلب",
        { duration: 8000 },
      );
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      void qc.invalidateQueries({ queryKey: ["gm", "inbox"] });
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر حفظ القرار");
    } finally {
      setBusy("");
    }
  }

  return (
    <article className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-semibold">
          {c.ref} —{" "}
          {c.customer ? <CustomerLink reservation={c.reservation_id} name={c.customer} /> : "—"}
        </h3>
        <span className="text-xs text-muted-foreground">
          {c.hotel} · {dateAr(c.check_in)} ← {dateAr(c.check_out)} · {c.by}
        </span>
      </header>
      <p className="rounded-lg bg-muted/50 px-3 py-2">
        <span className="text-muted-foreground">سبب الموظف: </span>
        {c.reason}
      </p>

      <section className="space-y-1">
        <h4 className="font-semibold">الغرف</h4>
        <ul className="divide-y rounded-lg border text-xs tabular-nums">
          <li className="flex items-center justify-between gap-3 px-3 py-1.5">
            <span>
              <b className="rounded bg-ok/15 px-1.5 py-0.5 text-ok">سكنت</b> غرف اتسكنت
            </span>
            <span>{formatMoney(c.kept_sell, c.currency)}</span>
          </li>
          {c.rooms.map((x) => (
            <li
              key={`${x.name}${x.unit_idx}`}
              className="flex items-center justify-between gap-3 px-3 py-1.5"
            >
              <span>
                <b className="rounded bg-bad/15 px-1.5 py-0.5 text-bad">لم تسكن</b> {x.name} #
                {x.unit_idx + 1}
                {x.note ? ` — ${x.note}` : ""}
              </span>
              <span>{formatMoney(x.sell, c.currency)}</span>
            </li>
          ))}
          {c.postponed.map((x) => (
            <li
              key={`${x.code}${x.unit_idx}`}
              className="flex items-center justify-between gap-3 px-3 py-1.5"
            >
              <span>
                <b className="rounded bg-warn/15 px-1.5 py-0.5 text-warn">مؤجلة</b> {x.name} #
                {x.unit_idx + 1}
                {x.guest ? ` — ${x.guest}` : ""} · {dateAr(x.to)} ← {dateAr(x.check_out)}
              </span>
              <span className={x.price_up ? "font-semibold text-bad" : ""}>
                {formatMoney(x.old_sell, c.currency)} ← {formatMoney(x.new_sell ?? 0, c.currency)}
                {x.price_up && " ⚠ زاد"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-1">
        <h4 className="font-semibold">حساب العميل</h4>
        <dl className="divide-y rounded-lg border tabular-nums">
          {(
            [
              ["العميل دفع", formatMoney(c.paid, c.currency), "+"],
              ["ثمن الغرف اللي سكنت", formatMoney(c.kept_sell, c.currency), "−"],
              ...(c.rooms.length > 0
                ? [["غرامة العميل (على الغرف اللي لم تسكن)", formatMoney(cf, c.currency), "−"]]
                : []),
              ...(c.postponed.length > 0
                ? [["الغرف المؤجلة بسعرها الجديد", formatMoney(c.new_total, c.currency), "−"]]
                : []),
            ] as [string, string, string][]
          ).map(([k, v, sign]) => (
            <div key={k} className="flex items-center justify-between gap-4 px-3 py-1.5">
              <dt className="text-muted-foreground">
                <span className="me-2 inline-block w-3 text-center">{sign}</span>
                {k}
              </dt>
              <dd>{v}</dd>
            </div>
          ))}
          <div
            className={`flex items-center justify-between gap-4 px-3 py-2 font-semibold ${owes > 0.005 ? "bg-bad/10" : "bg-ok/10"}`}
          >
            <dt>{owes > 0.005 ? "المتبقي على العميل" : "اللي يرجع للعميل"}</dt>
            <dd className={`text-base ${owes > 0.005 ? "text-bad" : ""}`}>
              {formatMoney(owes > 0.005 ? owes : back, c.currency)}
            </dd>
          </div>
        </dl>
        {c.postponed.some((x) => x.price_up) && (
          <p className="text-xs text-bad">
            ⚠ سعر الغرفة المؤجلة زاد عن سعرها الأصلي — الفرق بيتحمّله العميل ومحسوب في المتبقي.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="font-semibold">الغرامات (تقدر تعدّلها قبل القرار)</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block space-y-1 font-medium">
            غرامة العميل (بتتحصل منه)
            <Input
              type="number"
              min={0}
              value={customerFee}
              onChange={(e) => setCustomerFee(e.target.value)}
            />
          </label>
          <label className="block space-y-1 font-medium">
            غرامة الفندق علينا (بندفعها)
            <Input
              type="number"
              min={0}
              value={hotelFee}
              onChange={(e) => setHotelFee(e.target.value)}
            />
          </label>
        </div>
        {c.rooms.length > 0 && (
          <p
            className={`text-xs tabular-nums ${cf - hf < 0 ? "font-semibold text-bad" : "text-muted-foreground"}`}
          >
            صافي الغرامات علينا: {cf - hf >= 0 ? "+" : "−"}
            {formatMoney(Math.abs(cf - hf), c.currency)}
            {cf - hf < 0 && " (بنخسر على الغرفة دي)"}
          </p>
        )}
      </section>

      {owes > 0.005 ? (
        <label className="block space-y-1 font-medium">
          ميعاد دفع المتبقي{" "}
          <span className="font-normal text-muted-foreground">
            ({REST_WAYS.find((w) => w.key === c.pay_way)?.label ?? "طريقة الدفع مش محددة"})
          </span>
          <Input
            type="date"
            min={todayIso()}
            value={payDate}
            onChange={(e) => setPayDate(e.target.value)}
          />
        </label>
      ) : (
        back > 0.005 &&
        c.refund && (
          <p className="text-xs text-muted-foreground">
            الرد على: {c.refund.holder ?? "حساب العميل المسجل"} {c.refund.bank ?? ""}{" "}
            {c.refund.number ?? ""} (والموظف متعهد بصحة الحساب)
          </p>
        )
      )}

      {back > 0.005 && !c.refund && (
        <p className="rounded-lg border border-warn/50 bg-warn/10 p-3 text-xs">
          ⚠ بالغرامات دي العميل بقى ليه فلوس ({formatMoney(back, c.currency)})، ومفيش حساب بنكي للرد
          اتسجّل من موظف الحجوزات (هو بس اللي بيدخل البيانات ويتعهد بصحتها). لو وافقت هتقف الموافقة.
          ارفض واطلب منه يدخل حساب العميل، أو ارجع بالغرامة لرقم يخلّي العميل عليه مش ليه.
        </p>
      )}

      <section className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs">
        <h4 className="mb-1 font-semibold">لو وافقت هيتنفذ فورًا:</h4>
        <ul className="list-disc space-y-0.5 ps-5">
          <li>الغرف اللي سكنت بتفضل على الحجز الحالي.</li>
          {c.rooms.length > 0 && <li>الغرف اللي لم تسكن بتتلغي وتتحاسب بالغرامات اللي فوق.</li>}
          {c.postponed.length > 0 && (
            <li>
              الغرف المؤجلة بتتفتح كحجز جديد في نفس المجموعة بالتواريخ الجديدة وبسعرها الجديد.
            </li>
          )}
          <li>
            المقاصة بالسيستم: اللي دفعه العميل {formatMoney(c.paid, c.currency)} − الغرف اللي سكنت{" "}
            {formatMoney(c.kept_sell, c.currency)}
            {c.rooms.length > 0 ? ` − غرامته ${formatMoney(cf, c.currency)}` : ""}
            {c.postponed.length > 0 ? ` − المؤجلة ${formatMoney(c.new_total, c.currency)}` : ""}.
          </li>
          {owes > 0.005 ? (
            <li className="font-semibold text-bad">
              النتيجة: العميل لسه عليه {formatMoney(owes, c.currency)} — بيتسجّل عليه وبيتحصّل يوم{" "}
              {payDate ? dateAr(payDate) : "—"}.
            </li>
          ) : back > 0.005 ? (
            <li className="font-semibold">
              النتيجة: العميل هيتردله {formatMoney(back, c.currency)} — بيتفتح طلب رد باسمه
              {c.refund?.holder ? ` على حساب ${c.refund.holder}` : ""}.
            </li>
          ) : (
            <li className="font-semibold">
              النتيجة: الحساب متقفل بالظبط — مفيش للعميل ولا عليه حاجة.
            </li>
          )}
        </ul>
      </section>
      <label className="block space-y-1 font-medium">
        ملاحظة (لازم لو هترفض)
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          className="text-bad"
          disabled={!!busy}
          onClick={() => void go(false)}
        >
          {busy === "no" && <LoaderCircle className="size-4 animate-spin" />} ارفض
        </Button>
        <Button disabled={!!busy} onClick={() => void go(true)}>
          {busy === "yes" && <LoaderCircle className="size-4 animate-spin" />} وافق ونفّذ
        </Button>
      </div>
    </article>
  );
}
