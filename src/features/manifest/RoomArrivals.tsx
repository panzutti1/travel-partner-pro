// «تسكين الغرف» (owner 2026-11-22): every room of the booking gets its own «سكن» / «لم يسكن» (+ why). The rooms
// that did not check in are settled in ONE request to the general manager — what the customer paid, what the
// rooms that checked in cost, the hotel's fee and the customer's fee, and what goes back (to which account, with
// the employee's pledge). Nothing moves money here: the manager decides.
import { useState } from "react";
import { CoverageRooms } from "@/features/hotel-bookings/coverage";
import { PaymentsPanel } from "@/features/hotel-bookings/PaymentsPanel";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  LoaderCircle,
  Pencil,
  UserX,
  Search,
  BedDouble,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading } from "@/components/app/ui";
import { addDays, dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { REST_WAYS } from "@/features/new-booking/payment";
import { NativeSelect } from "@/components/app/ui";
import { fold } from "@/features/rooming-grid/grid";
import { detailQuery, hbKeys } from "@/features/hotel-bookings/api";
import {
  RefundPanel,
  emptyRefund,
  refundPayload,
  refundProblem,
  type RefundInput,
} from "@/features/new-booking/RefundPanel";
import {
  manifestKeys,
  markRooms,
  markRoomsCollect,
  previewMarks,
  requestRoomNoShow,
  roomArrivalsQuery,
  roomInfoQuery,
  roomSettlementQuery,
  type MarksPreview,
  type RoomArrival,
  type RoomMark,
} from "./api";
import { blockedText, hotelExtra, hotelToAsk, needsConfirm } from "./marks";
import { CheckinExAsk, type CheckinExMark } from "@/features/hotel-bookings/CheckinException";
import { MarksConfirmBody } from "./MarksConfirm";
import type { ManifestRow } from "./model";

type Draft = { status: "in" | "no_show" | "postponed" | null; note: string; to: string };
const keyOf = (r: Pick<RoomArrival, "room_type_id" | "unit_idx">) =>
  `${r.room_type_id}:${r.unit_idx}`;

export function RoomArrivalsBody({
  id,
  currency,
  onClose,
  onEdit,
}: {
  id: string;
  currency: string;
  onClose: () => void;
  onEdit?: ((r: RoomArrival) => void) | undefined;
}) {
  const qc = useQueryClient();
  const rooms = useQuery(roomArrivalsQuery(id));
  const settle = useQuery(roomSettlementQuery(id));
  const roomNos = useQuery(roomInfoQuery(id)).data ?? [];
  const noOf = (r: RoomArrival) =>
    roomNos.find((x) => x.room_type_id === r.room_type_id && x.unit_idx === r.unit_idx)?.room_no ??
    "";
  const detail = useQuery(detailQuery(id));
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<"no" | "name" | "price" | "status">("no");
  const [desc, setDesc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exMarks, setExMarks] = useState<CheckinExMark[] | null>(null);
  const [confirm, setConfirm] = useState<MarksPreview | null>(null);
  const [hotelFee, setHotelFee] = useState("");
  const [customerFee, setCustomerFee] = useState("");
  const [reason, setReason] = useState("");
  const [payWay, setPayWay] = useState("transfer");
  const [payDate, setPayDate] = useState("");
  const [refund, setRefund] = useState<RefundInput>(emptyRefund);

  const list = rooms.data ?? [];
  const cur = (r: RoomArrival): Draft =>
    draft[keyOf(r)] ?? { status: r.status, note: r.note, to: r.postpone_to ?? "" };
  const set = (r: RoomArrival, p: Partial<Draft>) =>
    setDraft((d) => ({ ...d, [keyOf(r)]: { ...cur(r), ...p } }));
  const money = detail.data?.currency ?? "EGP";
  const priceOf = (r: RoomArrival) => (r.sell > 0 ? r.sell : null);
  // the rooms shown: search + status filter, then the sort picked (ties keep the sheet's order)
  const view = list
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => {
      const c = cur(r);
      if (filter !== "all" && (c.status ?? "pending") !== filter) return false;
      const q = fold(search);
      return !q || fold(`${r.name} ${r.guest} ${noOf(r)} غرفة ${r.unit_idx + 1}`).includes(q);
    })
    .sort((a, b) => {
      const dir = desc ? -1 : 1;
      let c = 0;
      if (sort === "name") {
        const x = a.r.guest.trim();
        const y = b.r.guest.trim();
        c = !x && !y ? 0 : !x ? 1 : !y ? -1 : dir * x.localeCompare(y, "ar");
      } else if (sort === "price") {
        const x = priceOf(a.r);
        const y = priceOf(b.r);
        c = x === null && y === null ? 0 : x === null ? 1 : y === null ? -1 : dir * (x - y);
      } else if (sort === "status") {
        const rank = (r: RoomArrival) =>
          ["pending", "in", "no_show", "postponed"].indexOf(cur(r).status ?? "pending");
        c = dir * (rank(a.r) - rank(b.r));
      } else c = dir * (a.i - b.i);
      return c !== 0 ? c : a.i - b.i;
    });
  const changed = list.filter((r) => {
    const c = cur(r);
    return (
      c.status !== r.status ||
      (c.status === "no_show" && c.note !== r.note) ||
      (c.status === "postponed" && c.to !== (r.postpone_to ?? ""))
    );
  });
  const missingDate = changed.find((r) => cur(r).status === "postponed" && !cur(r).to);
  const missingNote = changed.find((r) => cur(r).status === "no_show" && cur(r).note.trim() === "");
  const s = settle.data;
  const open = s?.open ?? null;
  const allMarked = list.length > 0 && list.every((r) => cur(r).status !== null);
  const anyNo = list.some((r) => cur(r).status === "no_show" || cur(r).status === "postponed");
  const saved = changed.length === 0;

  const cf = Number(customerFee) || 0;
  const hf = Number(hotelFee) || 0;
  // paid − rooms that stayed − the customer's fee − the postponed rooms at their new price:
  // positive goes back to the customer, negative is what he still owes
  const net = s ? s.paid - s.kept_sell - cf - s.pp_new : 0;
  const back = Math.max(0, net);
  const owes = Math.max(0, -net);
  const today = todayIso();

  const marksNow = (): RoomMark[] =>
    changed.map((r) => {
      const c = cur(r);
      return {
        room_type_id: r.room_type_id,
        unit_idx: r.unit_idx,
        status: (c.status ?? "clear") as RoomMark["status"],
        note: c.note,
        ...(c.status === "postponed" ? { to: c.to } : {}),
      };
    });

  // rooms marked «سكن» now: show what each takes from the money paid and ask before saving (owner 2026-11-24)
  async function save() {
    if (missingNote) {
      setError("اكتب سبب «لم يسكن» لكل غرفة");
      return;
    }
    if (missingDate) {
      setError("اختار تاريخ التأجيل لكل غرفة مؤجلة");
      return;
    }
    const marks = marksNow();
    if (marks.some((m) => m.status === "in")) {
      setBusy(true);
      setError("");
      const pv = await previewMarks(id, marks);
      setBusy(false);
      if (pv && pv.blocked > 0) {
        setError(blockedText(pv));
        setExMarks(
          pv.rooms
            .filter((x) => !x.eligible)
            .map((x) => ({ room_type_id: x.room_type_id, unit_idx: x.unit_idx })),
        );
        return;
      }
      if (pv && needsConfirm(pv)) {
        setConfirm(pv);
        return;
      }
    }
    await doSave(marks);
  }

  async function doSave(marks: RoomMark[], atHotel = 0) {
    const confirmPv = confirm;
    setConfirm(null);
    setBusy(true);
    setError("");
    try {
      // asked «العميل دفع عند الفندق؟» → his answer is recorded (0 = «لأ»); not asked → «سكن» means he paid
      // what was agreed there, recorded by the server (owner 2026-12-18)
      if (atHotel > 0 || (confirmPv && hotelToAsk(confirmPv) > 0))
        await markRoomsCollect(id, marks, atHotel);
      else await markRooms(id, marks);
      setDraft({});
      await Promise.all([rooms.refetch(), settle.refetch()]);
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      const extra = confirmPv ? hotelExtra(confirmPv, atHotel) : 0;
      toast.success(
        extra > 0.005
          ? `اتحفظ تسكين الغرف — العميل دفع ${formatMoney(extra, confirmPv?.currency ?? "")} زيادة عند الفندق، اتحطت رصيد له`
          : "اتحفظ تسكين الغرف",
        extra > 0.005 ? { duration: 10000 } : {},
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const p =
      (reason.trim().length < 3 ? "اكتب سبب التسوية" : null) ??
      (s && !s.pp_priced ? "مفيش سعر للفندق في تاريخ التأجيل — اطلب من التعاقدات تسعيره" : null) ??
      (owes > 0.005 && !payDate ? "حدد العميل هيدفع المتبقي إمتى" : null) ??
      (owes > 0.005 && payDate < today ? "ميعاد الدفع لازم يكون النهارده أو بعده" : null) ??
      (back > 0.005 ? refundProblem(refund) : null);
    if (p) {
      setError(p);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await requestRoomNoShow(id, {
        hotelFee: hf,
        customerFee: cf,
        refund: back > 0.005 ? refundPayload(refund) : null,
        reason: reason.trim(),
        payWay: owes > 0.005 ? payWay : "",
        payDate: owes > 0.005 ? payDate : null,
      });
      toast.success("اتبعتت التسوية للمدير العام");
      await Promise.all([settle.refetch(), qc.invalidateQueries({ queryKey: manifestKeys.all })]);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر إرسال التسوية");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {confirm && (
        <Dialog open onOpenChange={(o) => !o && !busy && setConfirm(null)}>
          <DialogContent className="sm:max-w-md">
            <MarksConfirmBody
              pv={confirm}
              busy={busy}
              onBack={() => setConfirm(null)}
              onOk={(atHotel) => void doSave(marksNow(), atHotel)}
            />
          </DialogContent>
        </Dialog>
      )}
      {rooms.isLoading || settle.isLoading ? (
        <Loading />
      ) : rooms.error ? (
        <ErrorBox error={rooms.error} />
      ) : (
        <div className="space-y-4">
          <CoverageRooms id={id} />
          {exMarks && (
            <CheckinExAsk
              id={id}
              marks={exMarks}
              what="الغرف اللي اترفضت"
              onDone={() => {
                setExMarks(null);
                setError("");
              }}
              onCancel={() => setExMarks(null)}
            />
          )}
          <PaymentsPanel id={id} />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground" />
              <Input
                aria-label="بحث في الغرف"
                placeholder="ابحث باسم النزيل أو نوع أو رقم الغرفة…"
                className="ps-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label="ترتيب الغرف"
                className="w-auto min-w-[8rem]"
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
              >
                <option value="no">ترتيب: رقم الغرفة</option>
                <option value="name">ترتيب: النزيل</option>
                <option value="price">ترتيب: السعر</option>
                <option value="status">ترتيب: الحالة</option>
              </NativeSelect>
              <Button
                type="button"
                variant={desc ? "secondary" : "outline"}
                size="sm"
                aria-label={desc ? "ترتيب تنازلي" : "ترتيب تصاعدي"}
                onClick={() => setDesc((d) => !d)}
              >
                {desc ? "تنازلي" : "تصاعدي"}
              </Button>
              <NativeSelect
                aria-label="تصفية حالة الغرف"
                className="w-auto"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">كل الغرف ({list.length})</option>
                <option value="pending">لم تُحدّد بعد</option>
                <option value="in">مُسكنة</option>
                <option value="no_show">لم يسكن</option>
                <option value="postponed">مؤجلة</option>
              </NativeSelect>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card/60 shadow-sm">
            <div className="hidden gap-x-3 bg-primary/10 px-3 py-3 text-xs font-medium text-muted-foreground xl:grid xl:grid-cols-[1.5rem_minmax(0,1.1fr)_minmax(0,1.4fr)_6rem_6rem_2.5rem_7.5rem_10rem]">
              <span>#</span>
              <span>الغرفة</span>
              <span>النزيل</span>
              <span>الدخول</span>
              <span>الخروج</span>
              <span>الليالي</span>
              <span>السعر</span>
              <span className="text-end">الحالة / إجراءات</span>
            </div>
            <ul className="divide-y">
              {view.length === 0 && (
                <li className="p-4 text-center text-sm text-muted-foreground">
                  مفيش غرف مطابقة للبحث أو التصفية.
                </li>
              )}
              {view.map(({ r, i }) => {
                const c = cur(r);
                return (
                  <li
                    key={keyOf(r)}
                    className="space-y-2 px-4 py-3.5 transition-colors even:bg-muted/20 hover:bg-primary/5"
                  >
                    <div className="grid min-w-0 grid-cols-2 items-center gap-x-3 gap-y-3 text-sm xl:grid-cols-[1.5rem_minmax(0,1.1fr)_minmax(0,1.4fr)_6rem_6rem_2.5rem_7.5rem_10rem]">
                      <span className="tabular-nums text-muted-foreground">{i + 1}</span>
                      <span className="min-w-0 break-words font-medium">
                        <BedDouble className="me-1 inline size-3.5 text-muted-foreground" />
                        {r.name} #{r.unit_idx + 1}
                        {noOf(r) && (
                          <span className="ms-2 rounded bg-primary/10 px-1.5 text-xs text-primary">
                            غرفة {noOf(r)}
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 break-words">
                        {r.guest || <span className="text-muted-foreground">—</span>}
                      </span>
                      <span className="tabular-nums">
                        {detail.data ? dateAr(detail.data.check_in) : "—"}
                      </span>
                      <span className="tabular-nums">
                        {detail.data ? dateAr(detail.data.check_out) : "—"}
                        {r.extended_to && (
                          <span className="mt-0.5 block text-[11px] font-medium text-primary">
                            ممددة لحد {dateAr(r.extended_to)}
                            {r.extended_ref ? ` · ${r.extended_ref}` : ""}
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums">{r.nights}</span>
                      <span className="tabular-nums leading-tight">
                        {priceOf(r) === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <>
                            <b className="block text-[13px]">{formatMoney(r.sell, money)}</b>
                            {r.hotel !== false && (
                              <span className="text-[11px] text-muted-foreground">
                                {formatMoney(r.nights > 0 ? r.sell / r.nights : r.sell, money)} /
                                ليلة
                              </span>
                            )}
                          </>
                        )}
                      </span>
                      <span className="col-span-2 flex flex-wrap items-center gap-1 xl:col-span-1 xl:justify-end">
                        <span
                          className={cn(
                            "me-auto rounded-full border px-2.5 py-1 text-[11px] font-medium",
                            c.status === "in"
                              ? "border-good/40 bg-good/10 text-good"
                              : c.status === "no_show"
                                ? "border-bad/40 bg-bad/10 text-bad"
                                : "border-gold/40 bg-gold/10 text-gold",
                          )}
                        >
                          {c.status === "in"
                            ? "مُسكنة"
                            : c.status === "no_show"
                              ? "لم يسكن"
                              : c.status === "postponed"
                                ? "مؤجلة"
                                : "لم تُحدّد"}
                        </span>
                        {onEdit && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2"
                            aria-label={`تعديل الغرفة ${i + 1}`}
                            title="تعديل بيانات الغرفة"
                            onClick={() => onEdit(r)}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          disabled={!!open}
                          aria-label={`سكن — الغرفة ${i + 1}`}
                          title="سكن"
                          aria-pressed={c.status === "in"}
                          variant={c.status === "in" ? "default" : "outline"}
                          className="h-8 px-2"
                          onClick={() => set(r, { status: c.status === "in" ? null : "in" })}
                        >
                          <CheckCircle2 className="size-3.5" />
                          <span className="xl:hidden">سكن</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!!open}
                          aria-label={`لم يسكن — الغرفة ${i + 1}`}
                          title="لم يسكن"
                          aria-pressed={c.status === "no_show"}
                          variant={c.status === "no_show" ? "destructive" : "outline"}
                          className="h-8 px-2"
                          onClick={() =>
                            set(r, { status: c.status === "no_show" ? null : "no_show" })
                          }
                        >
                          <UserX className="size-3.5" />
                          <span className="xl:hidden">لم يسكن</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!!open}
                          aria-label={`أجّل — الغرفة ${i + 1}`}
                          title="أجّل"
                          aria-pressed={c.status === "postponed"}
                          variant={c.status === "postponed" ? "secondary" : "outline"}
                          className="h-8 px-2"
                          onClick={() =>
                            set(
                              r,
                              c.status === "postponed"
                                ? { status: null }
                                : { status: "postponed", to: c.to || addDays(today, 1) },
                            )
                          }
                        >
                          <CalendarClock className="size-3.5" />
                          <span className="xl:hidden">أجّل</span>
                        </Button>
                      </span>
                    </div>
                    {c.status === "postponed" && (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span>يتأجل ل</span>
                        <Button
                          type="button"
                          size="sm"
                          variant={c.to === addDays(today, 1) ? "default" : "outline"}
                          className="h-7"
                          disabled={!!open}
                          onClick={() => set(r, { to: addDays(today, 1) })}
                        >
                          بكرة
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={c.to === addDays(today, 2) ? "default" : "outline"}
                          className="h-7"
                          disabled={!!open}
                          onClick={() => set(r, { to: addDays(today, 2) })}
                        >
                          بعد بكرة
                        </Button>
                        <Input
                          type="date"
                          className="h-8 w-40"
                          min={addDays(today, 1)}
                          disabled={!!open}
                          value={c.to}
                          onChange={(e) => set(r, { to: e.target.value })}
                        />
                        {c.to && <span className="text-muted-foreground">{dateAr(c.to)}</span>}
                      </div>
                    )}
                    {c.status === "no_show" && (
                      <Input
                        value={c.note}
                        disabled={!!open}
                        onChange={(e) => set(r, { note: e.target.value })}
                        placeholder="سبب «لم يسكن» (مثلًا: العميل أجّل لبكرة)"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {!open && (
            <div className="sticky bottom-28 z-10 flex items-center justify-between gap-3 rounded-lg border bg-card p-3 lg:bottom-3">
              <p className="text-xs text-muted-foreground">
                {changed.length > 0
                  ? `${changed.length} غرفة بها تغييرات غير محفوظة`
                  : "كل التغييرات محفوظة"}
              </p>
              <Button onClick={() => void save()} disabled={busy || saved}>
                {busy && <LoaderCircle className="size-4 animate-spin" />} احفظ التسكين
              </Button>
            </div>
          )}

          {!open && saved && !allMarked && list.some((r) => cur(r).status !== null) && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              اتحفظ تسكين {list.filter((r) => cur(r).status !== null).length} من {list.length} غرف.
              فاضل {list.filter((r) => cur(r).status === null).length} غرفة لسه ما اتعلّمتش — علّمها
              (سكن / لم يسكن / أجّل) واحفظ، وساعتها بتظهر شاشة التسوية والفلوس والتغييرات.
            </p>
          )}

          {open ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              التسوية عند المدير العام — غرامة الفندق {formatMoney(open.hotel_fee, currency)}، غرامة
              العميل {formatMoney(open.customer_fee, currency)}، والراجع للعميل{" "}
              {formatMoney(open.refund_amount, currency)}.
            </p>
          ) : (
            saved &&
            allMarked &&
            anyNo &&
            s &&
            (s.rooms.length > 0 || s.postponed.length > 0) && (
              <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3 text-sm">
                <h4 className="font-display font-semibold">تسوية الغرف اللي لم تسكن</h4>
                <dl className="divide-y rounded-lg border bg-background tabular-nums">
                  {(
                    [
                      ["العميل دفع", formatMoney(s.paid, s.currency), ""],
                      [
                        `الغرف اللي سكنت (${list.length - s.rooms.length - s.postponed.length})`,
                        formatMoney(s.kept_sell, s.currency),
                        "",
                      ],
                      ...(s.rooms.length > 0
                        ? [
                            [
                              `الغرف اللي لم تسكن (${s.rooms.length})`,
                              formatMoney(s.ns_sell, s.currency),
                              "",
                            ],
                          ]
                        : []),
                      ...(s.postponed.length > 0
                        ? [
                            [
                              `الغرف المؤجلة (${s.postponed.length}) — سعرها قبل`,
                              formatMoney(s.pp_old, s.currency),
                              "",
                            ],
                            [
                              "سعرها بعد التأجيل",
                              s.pp_priced ? formatMoney(s.pp_new, s.currency) : "—",
                              s.pp_new > s.pp_old ? "font-semibold text-bad" : "",
                            ],
                          ]
                        : []),
                      ...(s.ns_cost > 0
                        ? [["تكلفة الغرف علينا", formatMoney(s.ns_cost, s.currency), ""]]
                        : []),
                    ] as [string, string, string][]
                  ).map(([k, v, cls]) => (
                    <div key={k} className="flex items-center justify-between gap-4 px-3 py-1.5">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className={cls}>{v}</dd>
                    </div>
                  ))}
                </dl>
                {s.postponed.length > 0 && (
                  <table className="w-full overflow-hidden rounded-lg border bg-background text-xs [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-1.5">
                    <thead>
                      <tr className="text-muted-foreground">
                        <th className="text-start">الغرفة</th>
                        <th className="text-start">التاريخ الجديد</th>
                        <th className="text-end">كان</th>
                        <th className="text-end">بقى</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {s.postponed.map((x) => (
                        <tr key={`${x.room_type_id ?? x.code}${x.unit_idx}`} className="border-t">
                          <td>
                            {x.name} #{x.unit_idx + 1}
                          </td>
                          <td>
                            {dateAr(x.to)} ← {dateAr(x.check_out)}
                          </td>
                          <td className="text-end">{formatMoney(x.old_sell, s.currency)}</td>
                          <td
                            className={
                              x.price_up || !x.priced
                                ? "text-end font-semibold text-bad"
                                : "text-end"
                            }
                          >
                            {x.priced ? formatMoney(x.new_sell ?? 0, s.currency) : "مفيش سعر"}
                            {x.price_up && " ⚠ السعر زاد"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block space-y-1 font-medium">
                    غرامة الفندق علينا
                    <Input
                      type="number"
                      min={0}
                      value={hotelFee}
                      onChange={(e) => setHotelFee(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1 font-medium">
                    غرامة العميل
                    <Input
                      type="number"
                      min={0}
                      max={s.ns_sell}
                      value={customerFee}
                      onChange={(e) => setCustomerFee(e.target.value)}
                    />
                  </label>
                </div>
                <div
                  className={
                    owes > 0.005
                      ? "flex items-center justify-between rounded-lg border border-bad/40 bg-bad/10 px-4 py-3"
                      : "flex items-center justify-between rounded-lg border border-ok/40 bg-ok/10 px-4 py-3"
                  }
                >
                  <span className="font-medium">
                    {owes > 0.005 ? "المتبقي على العميل" : "اللي يرجع للعميل"}
                  </span>
                  <b className="text-lg tabular-nums">
                    {formatMoney(owes > 0.005 ? owes : back, s.currency)}
                  </b>
                </div>
                {owes > 0.005 && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block space-y-1 font-medium">
                      هيدفعه إزاي
                      <NativeSelect value={payWay} onChange={(e) => setPayWay(e.target.value)}>
                        {REST_WAYS.map((w) => (
                          <option key={w.key} value={w.key}>
                            {w.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                    <label className="block space-y-1 font-medium">
                      وإمتى
                      <Input
                        type="date"
                        min={today}
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                      />
                    </label>
                  </div>
                )}
                {back > 0.005 && detail.data && (
                  <RefundPanel
                    customerId={detail.data.customer.id}
                    amount={back}
                    currency={s.currency}
                    value={refund}
                    onChange={setRefund}
                  />
                )}
                <label className="block space-y-1 font-medium">
                  سبب التسوية
                  <Input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="مثلًا: غرفتين اتأجلوا لبكرة"
                  />
                </label>
                <div className="flex justify-end">
                  <Button onClick={() => void send()} disabled={busy}>
                    {busy && <LoaderCircle className="size-4 animate-spin" />} ابعت للمدير العام
                  </Button>
                </div>
              </div>
            )
          )}
          {error && <p className="text-sm text-bad">{error}</p>}
        </div>
      )}
    </div>
  );
}

export function RoomArrivalsDialog({ row, onClose }: { row: ManifestRow; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto" dir="rtl">
        <DialogTitle>تسكين الغرف — {row.ref}</DialogTitle>
        <DialogDescription>
          علّم كل غرفة «سكن» أو «لم يسكن» (واكتب السبب). الغرف اللي لم تسكن بتتسوّى في طلب واحد
          للمدير العام.
        </DialogDescription>
        <RoomArrivalsBody id={row.reservation_id} currency={row.currency} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
