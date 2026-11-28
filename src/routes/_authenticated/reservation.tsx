import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BedDouble,
  Bus,
  CheckCircle2,
  ChevronRight,
  Coins,
  Pencil,
  Plus,
  Search as SearchIcon,
  Send,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Dl, ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  accommodationsQuery,
  currenciesQuery,
  vehicleTypesQuery,
} from "@/features/master-data/api";
import { CheckField, FormError, TextAreaField } from "@/features/master-data/components";
import {
  addExtra,
  addStay,
  addTransfer,
  amendSell,
  opsKeys,
  quoteStay,
  quoteTransfer,
  removeDraftLine,
  roomSummary,
  removeGuest,
  reservationQuery,
  saveGuest,
  setCost,
  setLineStatus,
  setReservationStatus,
  suppliersQuery,
  updateReservationHeader,
  type Guest,
  type LineKind,
  type ReservationDetail,
  type StayQuote,
  type TransferQuote,
} from "@/features/operations/api";
import {
  EVENT_LABELS,
  LINE_STATUS,
  MEAL_PLANS,
  RESERVATION_SOURCES,
  RESERVATION_STATUS,
  dateAr,
  dateTimeAr,
  formatMoney,
  WEEKDAYS,
  addDays,
  isoWeekday,
  nights,
  stayTotal,
} from "@/features/operations/model";
import { ActionDialog, Badge, NumberField, SectionCard } from "@/features/operations/components";
import { ReservationPayments } from "@/features/finance/ReservationPayments";

type StayPrefill = {
  hotel: string;
  checkIn: string;
  checkOut: string;
  meal: string;
  currency: string;
  roomType: string;
  qty: number;
};
type ReservationSearch = {
  id: string;
  hotel?: string;
  ci?: string;
  co?: string;
  meal?: string;
  cur?: string;
  room?: string;
  qty?: number;
};
const optStr = (s: Record<string, unknown>, k: string) =>
  typeof s[k] === "string" && s[k] !== "" ? { [k]: s[k] as string } : {};

export const Route = createFileRoute("/_authenticated/reservation")({
  // hotel/ci/co/meal/cur/room/qty come from the hotel search and open "add stay" pre-filled.
  validateSearch: (s: Record<string, unknown>): ReservationSearch => ({
    id: typeof s["id"] === "string" ? s["id"] : "",
    ...optStr(s, "hotel"),
    ...optStr(s, "ci"),
    ...optStr(s, "co"),
    ...(typeof s["meal"] === "string" ? { meal: s["meal"] } : {}),
    ...optStr(s, "cur"),
    ...optStr(s, "room"),
    ...(Number(s["qty"]) > 0 ? { qty: Math.floor(Number(s["qty"])) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "ملف الحجز — Valley X" },
      { name: "description", content: "تفاصيل الحجز وبنوده وحالاته وتاريخه." },
      { property: "og:title", content: "ملف الحجز — Valley X" },
      { property: "og:description", content: "تفاصيل الحجز وبنوده وحالاته وتاريخه." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReservationPage,
});

const resLabel = (s: string) => RESERVATION_STATUS[s as keyof typeof RESERVATION_STATUS] ?? s;
const lineLabel = (s: string) => LINE_STATUS[s as keyof typeof LINE_STATUS] ?? s;
const mealLabel = (m: string) => MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS];

type Ctx = {
  data: ReservationDetail;
  refresh: () => void;
  me: string | undefined;
  can: {
    modify: boolean;
    edit: boolean;
    cancelLine: boolean;
    approveCancel: boolean;
    costs: boolean;
    setCost: boolean;
  };
};

function ReservationPage() {
  const search = Route.useSearch();
  const { id } = search;
  const navigate = useNavigate({ from: "/reservation" });
  const prefill: StayPrefill | null = search.hotel
    ? {
        hotel: search.hotel,
        checkIn: search.ci ?? "",
        checkOut: search.co ?? "",
        meal: search.meal ?? "",
        currency: search.cur ?? "EGP",
        roomType: search.room ?? "",
        qty: search.qty ?? 1,
      }
    : null;
  const { allows, session } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    ...reservationQuery(id),
    enabled: Boolean(id) && allows("reservations.view"),
  });
  const [dialog, setDialog] = useState<
    | null
    | "stay"
    | "transfer"
    | "extra"
    | "header"
    | "submit"
    | "complete"
    | "cancel"
    | { guest: Guest | null }
  >(null);
  if (!id) return <p className="py-10 text-muted-foreground">لم يتم تحديد الحجز.</p>;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ تحميل الحجز" />;
  const data = q.data;
  const r = data.reservation;
  const open = !["cancelled", "completed"].includes(r.status);
  const me = session?.user.id;
  const ctx: Ctx = {
    data,
    me,
    refresh: () => {
      void qc.invalidateQueries({ queryKey: opsKeys.reservation(id) });
      void qc.invalidateQueries({ queryKey: opsKeys.reservations });
      void qc.invalidateQueries({ queryKey: ["fin"] });
    },
    can: {
      modify:
        open &&
        (allows("reservations.edit") ||
          (allows("reservations.create") && r.status === "draft" && r.created_by === me)),
      edit: open && r.status !== "draft" && allows("reservations.edit"),
      cancelLine: open && r.status !== "draft" && allows("reservations.cancel"),
      approveCancel: allows("cancellations.approve"),
      costs: allows("supplier_costs.view"),
      setCost:
        open &&
        allows("supplier_costs.view") &&
        (allows("rates.manage") || allows("reservations.edit")),
    },
  };
  const close = () => setDialog(null);
  return (
    <div className="space-y-5">
      <Link
        to="/reservations"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronRight className="size-4" />
        الحجوزات
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 dir="ltr" className="text-2xl font-semibold">
              {r.ref}
            </h1>
            <Badge status={r.status} label={resLabel(r.status)} />
          </div>
          <p className="mt-1 text-muted-foreground">
            {r.customer ? (
              <>
                <span dir="ltr">{r.customer.code}</span> —{" "}
                <CustomerLink id={r.customer.id} name={r.customer.name} />
              </>
            ) : (
              "—"
            )}
            {r.lead_guest && ` · ${r.lead_guest}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ctx.can.modify && (
            <Button variant="outline" size="sm" onClick={() => setDialog("header")}>
              <Pencil className="size-4" />
              تعديل البيانات
            </Button>
          )}
          {r.status === "draft" && ctx.can.modify && (
            <Button size="sm" onClick={() => setDialog("submit")}>
              <Send className="size-4" />
              إرسال للتأكيد
            </Button>
          )}
          {r.status === "confirmed" && allows("reservations.edit") && (
            <Button size="sm" onClick={() => setDialog("complete")}>
              <CheckCircle2 className="size-4" />
              إغلاق كمكتمل
            </Button>
          )}
          {open &&
            (allows("reservations.cancel") ||
              (r.status === "draft" && r.created_by === me && allows("reservations.create"))) && (
              <Button
                size="sm"
                variant="ghost"
                className="text-bad"
                onClick={() => setDialog("cancel")}
              >
                <XCircle className="size-4" />
                إلغاء الحجز
              </Button>
            )}
        </div>
      </header>
      {r.status === "cancelled" && (
        <p className="rounded-md border border-bad/30 bg-bad/5 p-3 text-sm text-bad">
          أُلغي في {dateTimeAr(r.cancelled_at)} — {r.cancel_reason}
        </p>
      )}

      <Totals data={data} costs={ctx.can.costs} />

      <SectionCard title="بيانات الحجز">
        <Dl
          items={[
            [
              "المصدر",
              RESERVATION_SOURCES[r.source as keyof typeof RESERVATION_SOURCES] ?? r.source,
            ],
            ["الأفراد", `${r.adults} بالغ، ${r.children} طفل`],
            ["تاريخ الإنشاء", dateTimeAr(r.created_at)],
            ["ملاحظات", r.notes || "—"],
            ["تعليمات التشغيل", r.ops_notes || "—"],
          ]}
        />
      </SectionCard>

      <ReservationPayments reservation={r} />

      <SectionCard
        title="الإقامات"
        actions={
          ctx.can.modify && (
            <>
              <Button size="sm" variant="ghost" asChild>
                <Link to="/hotel-search" search={{ reservation: id }}>
                  <SearchIcon className="size-4" />
                  بحث عن فندق
                </Link>
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDialog("stay")}>
                <BedDouble className="size-4" />
                إضافة إقامة
              </Button>
            </>
          )
        }
      >
        {data.stays.length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد إقامات.</p>
        ) : (
          <div className="space-y-3">
            {data.stays.map((s) => (
              <StayCard key={s.id} stay={s} ctx={ctx} />
            ))}
          </div>
        )}
      </SectionCard>
      <SectionCard
        title="النقل"
        actions={
          ctx.can.modify && (
            <Button size="sm" variant="outline" onClick={() => setDialog("transfer")}>
              <Bus className="size-4" />
              إضافة نقل
            </Button>
          )
        }
      >
        {data.transfers.length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد خدمات نقل.</p>
        ) : (
          <div className="space-y-3">
            {data.transfers.map((t) => (
              <TransferCard key={t.id} t={t} ctx={ctx} />
            ))}
          </div>
        )}
      </SectionCard>
      <SectionCard
        title="خدمات إضافية"
        actions={
          ctx.can.modify && (
            <Button size="sm" variant="outline" onClick={() => setDialog("extra")}>
              <Plus className="size-4" />
              إضافة خدمة
            </Button>
          )
        }
      >
        {data.extras.length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد خدمات إضافية.</p>
        ) : (
          <div className="space-y-3">
            {data.extras.map((e) => (
              <ExtraCard key={e.id} e={e} ctx={ctx} />
            ))}
          </div>
        )}
      </SectionCard>
      <SectionCard
        title="النزلاء"
        actions={
          ctx.can.modify && (
            <Button size="sm" variant="outline" onClick={() => setDialog({ guest: null })}>
              <UserPlus className="size-4" />
              إضافة نزيل
            </Button>
          )
        }
      >
        {data.guests.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            لم تُسجل أسماء النزلاء. قائمة الغرف تحتاج اسمًا لكل غرفة.
          </p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {data.guests.map((g) => {
              const stay = data.stays.find((s) => s.id === g.stay_id);
              return (
                <li key={g.id} className="flex items-center justify-between gap-2 p-3">
                  <div>
                    <p className="font-medium">
                      {g.full_name}{" "}
                      <span className="text-xs text-muted-foreground">
                        ({g.guest_type === "child" ? "طفل" : "بالغ"})
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {stay
                        ? `${stay.accommodation?.name ?? ""} · ${dateAr(stay.check_in)}`
                        : "غير مربوط بإقامة"}
                      {g.phone && ` · ${g.phone}`}
                    </p>
                  </div>
                  {ctx.can.modify && (
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="تعديل"
                        onClick={() => setDialog({ guest: g })}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="حذف"
                        onClick={() => {
                          void removeGuest(g.id)
                            .then(() => {
                              toast.success("تم الحذف");
                              ctx.refresh();
                            })
                            .catch((e: unknown) =>
                              toast.error(e instanceof Error ? e.message : "تعذر"),
                            );
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      <SectionCard title="سجل الحجز">
        <ol className="space-y-2 text-sm">
          {data.events.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-x-2 border-s-2 ps-3">
              <span className="font-medium">{EVENT_LABELS[e.event] ?? e.event}</span>
              <span className="text-muted-foreground">
                {dateTimeAr(e.created_at)} · {e.actor?.full_name ?? "—"}
              </span>
              {e.reason && <span className="w-full text-muted-foreground">{e.reason}</span>}
            </li>
          ))}
        </ol>
      </SectionCard>

      {(dialog === "stay" || (prefill && ctx.can.modify && dialog === null)) && (
        <AddStayDialog
          ctx={ctx}
          prefill={prefill}
          onClose={() => {
            close();
            if (prefill) void navigate({ search: { id }, replace: true });
          }}
        />
      )}
      {dialog === "transfer" && <AddTransferDialog ctx={ctx} onClose={close} />}
      {dialog === "extra" && <AddExtraDialog ctx={ctx} onClose={close} />}
      {dialog === "header" && <HeaderDialog ctx={ctx} onClose={close} />}
      {typeof dialog === "object" && dialog !== null && (
        <GuestDialog ctx={ctx} guest={dialog.guest} onClose={close} />
      )}
      {dialog === "submit" && (
        <ActionDialog
          title="إرسال الحجز للتأكيد"
          description="بعد الإرسال لا تُحذف البنود؛ تُلغى بسبب ويبقى تاريخها."
          submitLabel="إرسال"
          onSubmit={async () => {
            await setReservationStatus(r.id, "submit");
            toast.success("تم إرسال الحجز");
            ctx.refresh();
          }}
          onClose={close}
        />
      )}
      {dialog === "complete" && (
        <ActionDialog
          title="إغلاق الحجز كمكتمل"
          description="يُغلق بعد انتهاء كل البنود، وتتحول البنود المؤكدة إلى منفذة."
          submitLabel="إغلاق"
          onSubmit={async () => {
            await setReservationStatus(r.id, "complete");
            toast.success("تم إغلاق الحجز");
            ctx.refresh();
          }}
          onClose={close}
        />
      )}
      {dialog === "cancel" && (
        <ActionDialog
          title="إلغاء الحجز"
          description="تُلغى كل البنود المفتوحة ويُحفظ الحجز بتاريخه. رسوم الإلغاء تُسجل على كل بند قبل إلغاء الحجز."
          submitLabel="إلغاء الحجز"
          destructive
          needReason
          reasonLabel="سبب الإلغاء"
          onSubmit={async (reason) => {
            await setReservationStatus(r.id, "cancel", reason);
            toast.success("تم إلغاء الحجز");
            ctx.refresh();
          }}
          onClose={close}
        />
      )}
    </div>
  );
}

function Totals({ data, costs }: { data: ReservationDetail; costs: boolean }) {
  const byCurrency = useMemo(() => {
    const m = new Map<string, { sell: number; cost: number; costMissing: boolean }>();
    for (const t of data.totals) {
      const c = t.currency ?? "";
      const cur = m.get(c) ?? { sell: 0, cost: 0, costMissing: false };
      cur.sell += Number(t.sell_total ?? 0);
      if (t.cost_total === null) cur.costMissing = true;
      else cur.cost += Number(t.cost_total);
      m.set(c, cur);
    }
    return [...m.entries()];
  }, [data.totals]);
  if (byCurrency.length === 0) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {byCurrency.map(([c, v]) => (
        <div key={c} className="contents">
          <div className="rounded-lg border bg-card p-4">
            <div className="text-[0.8rem] text-muted-foreground">قيمة البيع ({c})</div>
            <div className="tabular mt-1 text-xl font-semibold">{formatMoney(v.sell, c)}</div>
          </div>
          {costs && (
            <div className="rounded-lg border bg-card p-4">
              <div className="text-[0.8rem] text-muted-foreground">تكلفة الشراء ({c})</div>
              <div className="tabular mt-1 text-xl font-semibold">{formatMoney(v.cost, c)}</div>
              {v.costMissing && <div className="text-xs text-warn">يوجد بند بتكلفة غير مسجلة</div>}
            </div>
          )}
          {costs && (
            <div className="rounded-lg border bg-card p-4">
              <div className="text-[0.8rem] text-muted-foreground">الربح المتوقع ({c})</div>
              <div
                className={`tabular mt-1 text-xl font-semibold ${v.sell - v.cost < 0 ? "text-bad" : ""}`}
              >
                {v.costMissing ? "—" : formatMoney(v.sell - v.cost, c)}
              </div>
              {!v.costMissing && v.sell > 0 && (
                <div className="text-xs text-muted-foreground">
                  هامش {(((v.sell - v.cost) / v.sell) * 100).toFixed(1)}٪
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function LineTotalsRow({ ctx, id, currency }: { ctx: Ctx; id: string; currency: string }) {
  const t = ctx.data.totals.find((x) => x.line_id === id);
  if (!t) return null;
  return (
    <p className="mt-2 text-sm">
      <span className="font-medium">الإجمالي: {formatMoney(t.sell_total, currency)}</span>
      {ctx.can.costs && (
        <span className="ms-3 text-muted-foreground">
          التكلفة: {t.cost_total === null ? "غير مسجلة" : formatMoney(t.cost_total, currency)}
        </span>
      )}
    </p>
  );
}

function LineActions({
  ctx,
  kind,
  id,
  status,
  currency,
  stayRooms,
  draft,
}: {
  ctx: Ctx;
  kind: LineKind;
  id: string;
  status: string;
  currency: string;
  stayRooms?: string[];
  draft: boolean;
}) {
  const [dialog, setDialog] = useState<
    null | "confirm" | "cancel" | "no_show" | "reopen" | "amend" | "cost"
  >(null);
  const [conf, setConf] = useState("");
  const [fee, setFee] = useState("0");
  const [feeCost, setFeeCost] = useState("0");
  const close = () => setDialog(null);
  const done = (msg: string) => {
    toast.success(msg);
    ctx.refresh();
  };
  const buttons: ReactNode[] = [];
  if (ctx.can.edit && status === "requested")
    buttons.push(
      <Button key="c" size="sm" variant="outline" onClick={() => setDialog("confirm")}>
        <CheckCircle2 className="size-4" />
        تأكيد
      </Button>,
    );
  if (ctx.can.edit && status === "confirmed") {
    buttons.push(
      <Button key="n" size="sm" variant="ghost" onClick={() => setDialog("no_show")}>
        لم يحضر
      </Button>,
    );
    buttons.push(
      <Button key="r" size="sm" variant="ghost" onClick={() => setDialog("reopen")}>
        إعادة للطلب
      </Button>,
    );
  }
  if (
    ctx.can.cancelLine &&
    (status === "requested" || (status === "confirmed" && ctx.can.approveCancel))
  )
    buttons.push(
      <Button
        key="x"
        size="sm"
        variant="ghost"
        className="text-bad"
        onClick={() => setDialog("cancel")}
      >
        إلغاء البند
      </Button>,
    );
  if (ctx.can.modify && !["cancelled"].includes(status) && !draft)
    buttons.push(
      <Button key="a" size="sm" variant="ghost" onClick={() => setDialog("amend")}>
        <Pencil className="size-4" />
        تعديل السعر
      </Button>,
    );
  if (ctx.can.setCost && status !== "cancelled")
    buttons.push(
      <Button key="k" size="sm" variant="ghost" onClick={() => setDialog("cost")}>
        <Coins className="size-4" />
        التكلفة
      </Button>,
    );
  if (draft && ctx.can.modify)
    buttons.push(
      <Button
        key="d"
        size="sm"
        variant="ghost"
        className="text-bad"
        onClick={() => {
          void removeDraftLine(kind, id)
            .then(() => done("تم حذف البند من المسودة"))
            .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "تعذر"));
        }}
      >
        <Trash2 className="size-4" />
        حذف
      </Button>,
    );
  return (
    <>
      {buttons.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{buttons}</div>}
      {dialog === "confirm" && (
        <ActionDialog
          title="تأكيد البند"
          submitLabel="تأكيد"
          onClose={close}
          extra={
            <TextField
              label={kind === "stay" ? "رقم تأكيد الفندق" : "رقم التأكيد (اختياري)"}
              value={conf}
              onChange={(e) => setConf(e.target.value)}
              required={kind === "stay"}
              maxLength={80}
              dir="ltr"
            />
          }
          onSubmit={async () => {
            await setLineStatus(kind, id, "confirmed", { confirmationNo: conf });
            done("تم التأكيد");
          }}
        />
      )}
      {dialog === "no_show" && (
        <ActionDialog
          title="تسجيل عدم الحضور"
          submitLabel="تسجيل"
          needReason
          onClose={close}
          onSubmit={async (reason) => {
            await setLineStatus(kind, id, "no_show", { reason });
            done("تم التسجيل");
          }}
        />
      )}
      {dialog === "reopen" && (
        <ActionDialog
          title="إعادة البند لانتظار التأكيد"
          submitLabel="إعادة"
          needReason
          onClose={close}
          onSubmit={async (reason) => {
            await setLineStatus(kind, id, "requested", { reason });
            done("تمت الإعادة");
          }}
        />
      )}
      {dialog === "cancel" && (
        <ActionDialog
          title="إلغاء البند"
          description="يبقى البند في الحجز بتاريخه، ولا يُحسب منه إلا رسوم الإلغاء."
          submitLabel="إلغاء البند"
          destructive
          needReason
          reasonLabel="سبب الإلغاء"
          onClose={close}
          extra={
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                label={`رسوم إلغاء على العميل (${currency})`}
                value={fee}
                onChange={setFee}
              />
              {ctx.can.costs && (
                <NumberField
                  label={`غرامة المورد (${currency})`}
                  value={feeCost}
                  onChange={setFeeCost}
                />
              )}
            </div>
          }
          onSubmit={async (reason) => {
            await setLineStatus(kind, id, "cancelled", {
              reason,
              cancelFee: Number(fee) || 0,
              cancelFeeCost: ctx.can.costs ? Number(feeCost) || 0 : 0,
            });
            done("تم إلغاء البند");
          }}
        />
      )}
      {dialog === "amend" && (
        <AmendDialog ctx={ctx} kind={kind} id={id} rooms={stayRooms ?? []} onClose={close} />
      )}
      {dialog === "cost" && (
        <CostDialog ctx={ctx} kind={kind} id={id} rooms={stayRooms ?? []} onClose={close} />
      )}
    </>
  );
}

function StayCard({ stay: s, ctx }: { stay: ReservationDetail["stays"][number]; ctx: Ctx }) {
  const cost = ctx.data.stayCosts.find((c) => c.stay_id === s.id);
  const roomCosts = (cost?.room_costs ?? {}) as Record<string, number>;
  const roomCostTotals = (cost?.room_cost_totals ?? {}) as Record<string, number>;
  const [nightsOpen, setNightsOpen] = useState(false);
  const nightly = s.rooms.filter((r) => Array.isArray(r.nightly_sell) && r.nightly_sell.length > 0);
  return (
    <div className={`rounded-md border p-3 ${s.status === "cancelled" ? "opacity-70" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {s.accommodation?.name ?? "—"}{" "}
            {s.supplier && (
              <span className="text-sm text-muted-foreground">
                — عبر <SupplierLink id={s.supplier_party_id} name={s.supplier.name} />
              </span>
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {dateAr(s.check_in)} ← {dateAr(s.check_out)} · {s.nights} ليالٍ ·{" "}
            {mealLabel(s.meal_plan)}
            {s.hotel_confirmation_no && ` · تأكيد ${s.hotel_confirmation_no}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {s.price_source === "manual" && <Badge status="priced" label="سعر يدوي" />}
          <Badge status={s.status} label={lineLabel(s.status)} />
        </div>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[0.78rem] text-muted-foreground">
              <th className="text-start font-medium">الغرفة</th>
              <th className="text-start font-medium">العدد</th>
              <th className="text-start font-medium">متوسط بيع/ليلة</th>
              <th className="text-start font-medium">إجمالي البيع</th>
              {ctx.can.costs && <th className="text-start font-medium">متوسط تكلفة/ليلة</th>}
              {ctx.can.costs && <th className="text-start font-medium">إجمالي التكلفة</th>}
            </tr>
          </thead>
          <tbody>
            {s.rooms.map((r) => (
              <tr key={r.id}>
                <td dir="ltr" className="text-start">
                  {r.room_type_code}
                </td>
                <td>{r.qty}</td>
                <td>{formatMoney(r.sell_unit, s.currency)}</td>
                <td className="font-medium">{formatMoney(r.sell_total, s.currency)}</td>
                {ctx.can.costs && (
                  <td>{formatMoney(roomCosts[r.room_type_code] ?? null, s.currency)}</td>
                )}
                {ctx.can.costs && (
                  <td>{formatMoney(roomCostTotals[r.room_type_code] ?? null, s.currency)}</td>
                )}
              </tr>
            ))}
            {s.children > 0 && (
              <tr>
                <td>طفل</td>
                <td>{s.children}</td>
                <td>{formatMoney(s.child_sell_unit, s.currency)}</td>
                <td className="font-medium">{formatMoney(s.child_sell_total, s.currency)}</td>
                {ctx.can.costs && <td>{formatMoney(cost?.child_cost_unit ?? null, s.currency)}</td>}
                {ctx.can.costs && (
                  <td>{formatMoney(cost?.child_cost_total ?? null, s.currency)}</td>
                )}
              </tr>
            )}
            {Number(s.free_rooms) > 0 && (
              <tr>
                <td>مجاني (FOC)</td>
                <td>−{s.free_rooms}</td>
                <td>{formatMoney(s.free_sell_unit, s.currency)}</td>
                <td className="font-medium">−{formatMoney(s.free_sell_total, s.currency)}</td>
                {ctx.can.costs && <td>{formatMoney(cost?.free_cost_unit ?? null, s.currency)}</td>}
                {ctx.can.costs && (
                  <td>−{formatMoney(cost?.free_cost_total ?? null, s.currency)}</td>
                )}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {nightly.length > 0 && (
        <div className="mt-1">
          <button
            type="button"
            className="text-xs text-primary hover:underline"
            onClick={() => setNightsOpen(!nightsOpen)}
          >
            {nightsOpen ? "إخفاء" : "عرض"} سعر البيع لكل ليلة
          </button>
          {nightsOpen && (
            <div className="mt-1 overflow-x-auto">
              <table className="text-xs">
                <thead>
                  <tr className="text-muted-foreground">
                    <th className="px-2 text-start font-medium">الليلة</th>
                    {nightly.map((r) => (
                      <th key={r.id} dir="ltr" className="px-2 text-start font-medium">
                        {r.room_type_code}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(nightly[0]?.nightly_sell as { date: string }[]).map((n0) => (
                    <tr key={n0.date}>
                      <td className="whitespace-nowrap px-2">{dateAr(n0.date)}</td>
                      {nightly.map((r) => {
                        const p = (r.nightly_sell as { date: string; price: number }[]).find(
                          (x) => x.date === n0.date,
                        );
                        return (
                          <td key={r.id} className="px-2 tabular-nums">
                            {formatMoney(p?.price ?? null, s.currency)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {Number(s.sell_adjustment) !== 0 && (
        <p className="text-sm text-muted-foreground">
          تسوية: {formatMoney(s.sell_adjustment, s.currency)} — {s.adjustment_reason}
        </p>
      )}
      {s.price_note && <p className="text-sm text-muted-foreground">سبب السعر: {s.price_note}</p>}
      {s.status === "cancelled" && (
        <p className="text-sm text-bad">
          ملغى: {s.cancel_reason}
          {Number(s.cancel_fee) > 0 && ` · رسوم ${formatMoney(s.cancel_fee, s.currency)}`}
        </p>
      )}
      <LineTotalsRow ctx={ctx} id={s.id} currency={s.currency} />
      <LineActions
        ctx={ctx}
        kind="stay"
        id={s.id}
        status={s.status}
        currency={s.currency}
        stayRooms={s.rooms.map((r) => r.room_type_code)}
        draft={ctx.data.reservation.status === "draft"}
      />
    </div>
  );
}

function TransferCard({ t, ctx }: { t: ReservationDetail["transfers"][number]; ctx: Ctx }) {
  const cost = ctx.data.transferCosts.find((c) => c.transfer_id === t.id);
  return (
    <div className={`rounded-md border p-3 ${t.status === "cancelled" ? "opacity-70" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {t.route_from} ← {t.route_to}{" "}
            {t.supplier && (
              <span className="text-sm text-muted-foreground">
                — <SupplierLink id={t.supplier_party_id} name={t.supplier.name} />
              </span>
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {dateAr(t.service_date)}
            {t.service_time && ` · ${t.service_time.slice(0, 5)}`} · {t.seats} كرسي
            {t.vehicle && ` · ${t.vehicle.name_ar}`}
            {t.confirmation_no && ` · تأكيد ${t.confirmation_no}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {t.price_source === "manual" && <Badge status="priced" label="سعر يدوي" />}
          <Badge status={t.status} label={lineLabel(t.status)} />
        </div>
      </div>
      <p className="mt-1 text-sm">
        سعر الكرسي: {formatMoney(t.sell_per_seat, t.currency)}
        {ctx.can.costs && (
          <span className="ms-3 text-muted-foreground">
            التكلفة: {cost ? formatMoney(cost.cost_per_seat, t.currency) : "غير مسجلة"}
          </span>
        )}
      </p>
      {t.status === "cancelled" && <p className="text-sm text-bad">ملغى: {t.cancel_reason}</p>}
      <LineTotalsRow ctx={ctx} id={t.id} currency={t.currency} />
      <LineActions
        ctx={ctx}
        kind="transfer"
        id={t.id}
        status={t.status}
        currency={t.currency}
        draft={ctx.data.reservation.status === "draft"}
      />
    </div>
  );
}

function ExtraCard({ e, ctx }: { e: ReservationDetail["extras"][number]; ctx: Ctx }) {
  return (
    <div className={`rounded-md border p-3 ${e.status === "cancelled" ? "opacity-70" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{e.description}</p>
          <p className="text-sm text-muted-foreground">
            {e.qty} × {formatMoney(e.sell_unit, e.currency)}
            {e.service_date && ` · ${dateAr(e.service_date)}`}
            {e.supplier && (
              <>
                {" "}
                · <SupplierLink id={e.supplier_party_id} name={e.supplier.name} />
              </>
            )}
          </p>
        </div>
        <Badge status={e.status} label={lineLabel(e.status)} />
      </div>
      <LineTotalsRow ctx={ctx} id={e.id} currency={e.currency} />
      <LineActions
        ctx={ctx}
        kind="extra"
        id={e.id}
        status={e.status}
        currency={e.currency}
        draft={ctx.data.reservation.status === "draft"}
      />
    </div>
  );
}

// ---------------------------------------------------------------- add stay
type RoomRow = { roomTypeId: string; qty: string; sell: string };

function availabilityText(a: StayQuote["availability"][string] | undefined, nightsCount: number) {
  if (!a) return { text: "بالطلب", tone: "text-muted-foreground" };
  if (a.stop_sale) return { text: "موقوف البيع", tone: "text-bad" };
  if (!a.tracked)
    return {
      text: a.tracked_nights
        ? `بالطلب (${nightsCount - a.tracked_nights} ليلة بدون مخصص)`
        : "بالطلب",
      tone: "text-muted-foreground",
    };
  const n = Math.max(a.available ?? 0, 0);
  return {
    text: n ? `متاح ${n}` : "ممتلئ",
    tone: n === 0 ? "text-bad" : n <= 2 ? "text-[oklch(0.45_0.11_65)]" : "text-good",
  };
}

function AddStayDialog({
  ctx,
  prefill,
  onClose,
}: {
  ctx: Ctx;
  prefill: StayPrefill | null;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const hotels = useQuery(accommodationsQuery);
  const currencies = useQuery(currenciesQuery);
  // Empty for users without suppliers.view; they buy from the hotel's own account by default.
  const suppliers = useQuery(suppliersQuery(["hotel", "agency"]));
  const r = ctx.data.reservation;
  const [f, setF] = useState({
    hotel: prefill?.hotel ?? "",
    supplier: "",
    checkIn: prefill?.checkIn ?? "",
    checkOut: prefill?.checkOut ?? "",
    meal: prefill?.meal ?? "",
    currency: prefill?.currency ?? "EGP",
    children: "0",
    childSell: "",
    free: "0",
    adj: "0",
    adjReason: "",
    note: "",
    notes: "",
  });
  const [rooms, setRooms] = useState<RoomRow[]>([
    { roomTypeId: prefill?.roomType ?? "", qty: String(prefill?.qty ?? 1), sell: "" },
  ]);
  const [showNights, setShowNights] = useState(false);
  const [error, setError] = useState("");
  const hotel = (hotels.data ?? []).find((h) => h.id === f.hotel);
  const supplier = f.supplier || hotel?.supplier_party_id || "";
  const types = (hotel?.room_types ?? [])
    .filter((t) => t.is_active && t.room_type)
    .map((t) => ({
      id: t.room_type_id,
      code: t.room_type?.code ?? "",
      name: t.room_type?.name_ar ?? "",
      sort: t.room_type?.sort_order ?? 0,
    }))
    .sort((a, b) => a.sort - b.sort);
  const codeOf = (id: string) => types.find((t) => t.id === id)?.code ?? "";
  const n = nights(f.checkIn, f.checkOut);
  const ready = Boolean(f.hotel && r.customer && n > 0 && n <= 60);
  const quoteQ = useQuery({
    queryKey: [
      "ops",
      "quote-stay",
      f.hotel,
      supplier,
      r.customer?.id,
      f.checkIn,
      f.checkOut,
      f.meal,
      f.currency,
    ],
    queryFn: () =>
      quoteStay({
        accommodation: f.hotel,
        supplier: supplier || null,
        customer: r.customer?.id ?? "",
        checkIn: f.checkIn,
        checkOut: f.checkOut,
        mealPlan: f.meal,
        currency: f.currency,
      }),
    enabled: ready,
    retry: false,
  });
  const quote = ready ? (quoteQ.data ?? null) : null;
  const sellOf = (code: string) => roomSummary(quote?.sell, code);
  const costOf = (code: string) => roomSummary(quote?.cost, code);
  const chosen = rooms.filter((x) => x.roomTypeId);
  const preview = quote
    ? stayTotal({
        nights: n,
        rooms: chosen.map((x) => ({
          qty: Number(x.qty) || 0,
          rateTotal: sellOf(codeOf(x.roomTypeId))?.total ?? null,
          manualUnit: x.sell.trim() === "" ? null : Number(x.sell),
        })),
        children: Number(f.children) || 0,
        childRateTotal: quote.sell._child.total,
        childManualUnit: f.childSell.trim() === "" ? null : Number(f.childSell),
        freeRooms: Number(f.free) || 0,
        dblRateTotal: sellOf("DBL")?.total ?? null,
        adjustment: Number(f.adj) || 0,
      })
    : null;
  // A manual price per night is free between the minimum and the sell price; below needs the GM.
  const minAvgOf = (row: RoomRow) => {
    const s = sellOf(codeOf(row.roomTypeId));
    return s?.complete && s.min_total != null ? s.min_total / n : null;
  };
  const belowMin = chosen.filter((x) => {
    const m = minAvgOf(x);
    return x.sell.trim() !== "" && m !== null && Number(x.sell) * n < m * n - 0.005;
  });
  const manualHint = (row: RoomRow) => {
    const s = sellOf(codeOf(row.roomTypeId));
    const m = minAvgOf(row);
    if (!s?.complete || m === null) return "فارغ = سعر التقويم لكل ليلة";
    return m < (s.avg ?? 0)
      ? `مسموح من ${formatMoney(Math.ceil(m * 100) / 100, f.currency)} لليلة`
      : "فارغ = سعر التقويم لكل ليلة";
  };
  const overbooked = chosen.filter((x) => {
    const a = quote?.availability[codeOf(x.roomTypeId)];
    return a && (a.stop_sale || (a.tracked && (Number(x.qty) || 0) > (a.available ?? 0)));
  });
  const addRoom = (id: string) => {
    if (rooms.some((x) => x.roomTypeId === id)) return;
    const empty = rooms.findIndex((x) => !x.roomTypeId);
    if (empty >= 0) setRooms(rooms.map((x, j) => (j === empty ? { ...x, roomTypeId: id } : x)));
    else setRooms([...rooms, { roomTypeId: id, qty: "1", sell: "" }]);
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!f.hotel) throw new Error("اختر الفندق");
      if (!supplier)
        throw new Error("الفندق ليس له أسعار تكلفة بعد؛ اطلب من التعاقدات إدخالها أو اختر وكالة");
      if (n <= 0) throw new Error("تاريخ المغادرة يجب أن يكون بعد الوصول");
      if (chosen.length === 0) throw new Error("أضف نوع غرفة");
      await addStay({
        reservation: r.id,
        accommodation: f.hotel,
        supplier,
        checkIn: f.checkIn,
        checkOut: f.checkOut,
        mealPlan: f.meal,
        currency: f.currency,
        rooms: chosen.map((x) => ({
          room_type_id: x.roomTypeId,
          qty: Math.floor(Number(x.qty) || 0),
          sell_unit: x.sell.trim() === "" ? null : Number(x.sell),
        })),
        children: Number(f.children) || 0,
        childSellUnit: f.childSell.trim() === "" ? null : Number(f.childSell),
        freeRooms: Number(f.free) || 0,
        sellAdjustment: Number(f.adj) || 0,
        adjustmentReason: f.adjReason.trim(),
        priceNote: f.note.trim(),
        manualCosts: null,
        notes: f.notes.trim(),
      });
    },
    onSuccess: () => {
      toast.success("تمت إضافة الإقامة بأسعار كل ليلة مثبتة");
      ctx.refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإضافة"),
  });
  const upd = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="إضافة إقامة"
      description="سعر كل ليلة يُؤخذ من تقويم أسعار الفندق (وسط الأسبوع، الويك إند، الأيام الخاصة) ويُثبت في الحجز."
      submitLabel="إضافة"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="الفندق"
          value={f.hotel}
          onChange={(e) => {
            upd({ hotel: e.target.value, supplier: "" });
            setRooms([{ roomTypeId: "", qty: "1", sell: "" }]);
          }}
        >
          <option value="">اختر</option>
          {(hotels.data ?? [])
            .filter((h) => h.status === "active")
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="نشتري من"
          value={f.supplier}
          onChange={(e) => upd({ supplier: e.target.value })}
          hint="الافتراضي: الفندق نفسه؛ أو اختر وكالة لو بنشتري عن طريق وسيط (DR)"
        >
          <option value="">الفندق نفسه</option>
          {(suppliers.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="الوصول"
          type="date"
          dir="ltr"
          value={f.checkIn}
          onChange={(e) => upd({ checkIn: e.target.value })}
          required
        />
        <TextField
          label="المغادرة"
          type="date"
          dir="ltr"
          value={f.checkOut}
          min={f.checkIn || undefined}
          onChange={(e) => upd({ checkOut: e.target.value })}
          required
          hint={n > 0 ? `${n} ليالٍ` : undefined}
        />
        <SelectField label="الوجبات" value={f.meal} onChange={(e) => upd({ meal: e.target.value })}>
          {Object.entries(MEAL_PLANS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => upd({ currency: e.target.value })}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === f.currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
      </div>

      <p className="-mt-2 text-xs">
        <Link
          to="/hotel-search"
          search={{
            reservation: r.id,
            ...(f.checkIn ? { ci: f.checkIn } : {}),
            ...(f.checkOut ? { co: f.checkOut } : {}),
          }}
          className="text-primary hover:underline"
        >
          لا تعرف الفندق؟ ابحث بالمحافظة والمدينة والسعر والتاريخ
        </Link>
      </p>
      {ready && (
        <div className="rounded-md border text-sm">
          {quoteQ.error ? (
            <p className="p-3 text-bad">
              {quoteQ.error instanceof Error ? quoteQ.error.message : "تعذر حساب السعر"}
            </p>
          ) : !quote ? (
            <p className="p-3 text-muted-foreground">جارٍ حساب الأسعار…</p>
          ) : (
            <>
              <table className="w-full">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">الغرفة</th>
                    <th className="px-3 py-2 text-start font-medium">متوسط الليلة</th>
                    <th className="px-3 py-2 text-start font-medium">الحد الأدنى/ليلة</th>
                    <th className="px-3 py-2 text-start font-medium">الإجمالي ({n} ليالٍ)</th>
                    {quote.cost && <th className="px-3 py-2 text-start font-medium">التكلفة</th>}
                    <th className="px-3 py-2 text-start font-medium">الإتاحة</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {types.map((t) => {
                    const s = sellOf(t.code);
                    const c = costOf(t.code);
                    const a = availabilityText(quote.availability[t.code], n);
                    return (
                      <tr key={t.id} className="border-t">
                        <td className="px-3 py-1.5">
                          <span dir="ltr" className="font-medium">
                            {t.code}
                          </span>{" "}
                          <span className="text-muted-foreground">{t.name}</span>
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">
                          {s?.complete ? (
                            formatMoney(s.avg, f.currency)
                          ) : (
                            <span className="text-muted-foreground">
                              {s ? "غير مكتمل" : "بدون سعر"}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                          {s?.complete && s.min_avg != null
                            ? s.min_avg < (s.avg ?? 0)
                              ? formatMoney(s.min_avg, f.currency)
                              : "= البيع"
                            : "—"}
                        </td>
                        <td className="px-3 py-1.5 font-medium tabular-nums">
                          {s?.complete ? formatMoney(s.total, f.currency) : "—"}
                        </td>
                        {quote.cost && (
                          <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                            {c?.complete ? formatMoney(c.total, f.currency) : "—"}
                          </td>
                        )}
                        <td className={`px-3 py-1.5 text-xs ${a.tone}`}>{a.text}</td>
                        <td className="px-2 py-1 text-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={rooms.some((x) => x.roomTypeId === t.id)}
                            onClick={() => addRoom(t.id)}
                          >
                            <Plus className="size-4" />
                            اختر
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="border-t bg-muted/20">
                    <td className="px-3 py-1.5">طفل</td>
                    <td className="px-3 py-1.5 tabular-nums" colSpan={2}>
                      {quote.sell._child.complete
                        ? `${formatMoney(quote.sell._child.total, f.currency)} للطفل عن الإقامة`
                        : "بدون سعر طفل"}
                    </td>
                    <td colSpan={quote.cost ? 3 : 2} />
                  </tr>
                </tbody>
              </table>
              {quote.issues.length > 0 && (
                <div className="border-t p-3">
                  {quote.issues.map((i) => (
                    <p key={i} className="text-bad">
                      {i}
                    </p>
                  ))}
                </div>
              )}
              {chosen.length > 0 && (
                <div className="border-t px-3 py-2">
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={() => setShowNights(!showNights)}
                  >
                    {showNights ? "إخفاء" : "عرض"} سعر كل ليلة
                  </button>
                  {showNights && (
                    <div className="mt-2 overflow-x-auto">
                      <table className="text-xs">
                        <thead>
                          <tr className="text-muted-foreground">
                            <th className="px-2 text-start font-medium">الليلة</th>
                            {chosen.map((x) => (
                              <th
                                key={x.roomTypeId}
                                dir="ltr"
                                className="px-2 text-start font-medium"
                              >
                                {codeOf(x.roomTypeId)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from({ length: n }, (_, i) => addDays(f.checkIn, i)).map((d) => (
                            <tr key={d}>
                              <td className="whitespace-nowrap px-2">
                                {dateAr(d)}{" "}
                                <span className="text-muted-foreground">
                                  {WEEKDAYS.find((w) => w.iso === isoWeekday(d))?.short}
                                </span>
                              </td>
                              {chosen.map((x) => {
                                const night = sellOf(codeOf(x.roomTypeId))?.nights.find(
                                  (y) => y.date === d,
                                );
                                return (
                                  <td key={x.roomTypeId} className="px-2 tabular-nums">
                                    {night?.price != null
                                      ? formatMoney(night.price, f.currency)
                                      : "—"}
                                    {night?.special ? " • خاص" : night?.weekend ? " • ويك إند" : ""}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-md border p-3">
        <p className="text-sm font-medium">الغرف المطلوبة</p>
        {!hotel ? (
          <p className="text-sm text-muted-foreground">اختر الفندق أولًا.</p>
        ) : types.length === 0 ? (
          <p className="text-sm text-bad">لا توجد أنواع غرف مربوطة بهذا الفندق.</p>
        ) : (
          rooms.map((row, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_6rem_10rem_auto]">
              <SelectField
                label="النوع"
                value={row.roomTypeId}
                onChange={(e) =>
                  setRooms(
                    rooms.map((x, j) => (j === i ? { ...x, roomTypeId: e.target.value } : x)),
                  )
                }
              >
                <option value="">اختر</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name}
                  </option>
                ))}
              </SelectField>
              <NumberField
                label="عدد الغرف"
                step="1"
                min={1}
                value={row.qty}
                onChange={(v) => setRooms(rooms.map((x, j) => (j === i ? { ...x, qty: v } : x)))}
              />
              <NumberField
                label="سعر يدوي/ليلة (اختياري)"
                value={row.sell}
                onChange={(v) => setRooms(rooms.map((x, j) => (j === i ? { ...x, sell: v } : x)))}
                hint={manualHint(row)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="self-end"
                aria-label="حذف الصف"
                disabled={rooms.length === 1}
                onClick={() => setRooms(rooms.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))
        )}
        {hotel && types.length > rooms.length && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setRooms([...rooms, { roomTypeId: "", qty: "1", sell: "" }])}
          >
            <Plus className="size-4" />
            نوع آخر
          </Button>
        )}
        {belowMin.length > 0 && (
          <p className="rounded-md bg-bad/5 p-2 text-sm text-bad">
            السعر أقل من الحد الأدنى للبيع في:{" "}
            {belowMin.map((x) => codeOf(x.roomTypeId)).join("، ")}.{" "}
            {allows("discounts.approve")
              ? "اكتب السبب في «سبب السعر المختلف» وسيُسجل."
              : "يحتاج موافقة المدير؛ لن يُحفظ بهذا السعر."}
          </p>
        )}
        {overbooked.length > 0 && (
          <p className="rounded-md bg-bad/5 p-2 text-sm text-bad">
            لا توجد غرف كافية في: {overbooked.map((x) => codeOf(x.roomTypeId)).join("، ")}.{" "}
            {allows("reservations.approve")
              ? "يمكنك الحجز فوق المتاح (Overbooking) وسيُسجل في سجل الحجز."
              : "الحجز فوق المتاح يحتاج موافقة المدير العام."}
          </p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <NumberField
          label="عدد الأطفال"
          step="1"
          value={f.children}
          onChange={(v) => upd({ children: v })}
        />
        <NumberField
          label="سعر يدوي للطفل/ليلة (اختياري)"
          value={f.childSell}
          onChange={(v) => upd({ childSell: v })}
        />
        <NumberField
          label="غرف مجانية (مكافئ دبل)"
          step="0.5"
          value={f.free}
          onChange={(v) => upd({ free: v })}
        />
        <NumberField
          label="تسوية على الإجمالي (+/−)"
          min={-1e9}
          value={f.adj}
          onChange={(v) => upd({ adj: v })}
        />
        <TextField
          className="sm:col-span-2"
          label="سبب التسوية"
          value={f.adjReason}
          onChange={(e) => upd({ adjReason: e.target.value })}
          maxLength={500}
        />
      </div>
      <TextAreaField
        label="سبب السعر المختلف (مطلوب إذا غيّرت السعر)"
        value={f.note}
        onChange={(e) => upd({ note: e.target.value })}
        maxLength={500}
        rows={2}
      />
      <TextAreaField
        label="ملاحظات البند"
        value={f.notes}
        onChange={(e) => upd({ notes: e.target.value })}
        maxLength={1000}
        rows={2}
      />
      {preview !== null && (
        <p className="text-sm font-medium">
          الإجمالي المتوقع: {formatMoney(preview, f.currency)}{" "}
          <span className="font-normal text-muted-foreground">
            (يُعاد حسابه في قاعدة البيانات عند الحفظ)
          </span>
        </p>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

// ---------------------------------------------------------------- add transfer
function AddTransferDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const suppliers = useQuery(suppliersQuery(["transport", "agency"]));
  const vehicles = useQuery(vehicleTypesQuery);
  const currencies = useQuery(currenciesQuery);
  const r = ctx.data.reservation;
  const [f, setF] = useState({
    supplier: "",
    date: "",
    time: "",
    from: "",
    to: "",
    vehicle: "",
    seats: "",
    currency: "EGP",
    sell: "",
    adj: "0",
    adjReason: "",
    note: "",
    cost: "",
    notes: "",
  });
  const [quote, setQuote] = useState<TransferQuote | null>(null);
  const [error, setError] = useState("");
  const getQuote = useMutation({
    mutationFn: () => {
      if (!f.from.trim() || !f.to.trim() || !f.date || !r.customer)
        throw new Error("أدخل المسار والتاريخ أولًا");
      return quoteTransfer({
        supplier: f.supplier || null,
        customer: r.customer.id,
        from: f.from,
        to: f.to,
        vehicle: f.vehicle || null,
        date: f.date,
        currency: f.currency,
      });
    },
    onSuccess: (q) => {
      setQuote(q);
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر حساب السعر"),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!f.supplier) throw new Error("اختر شركة النقل");
      if (!f.date || !(Number(f.seats) >= 1)) throw new Error("أدخل التاريخ وعدد الكراسي");
      await addTransfer({
        reservation: r.id,
        supplier: f.supplier,
        date: f.date,
        time: f.time,
        from: f.from.trim(),
        to: f.to.trim(),
        vehicle: f.vehicle || null,
        seats: Math.floor(Number(f.seats)),
        currency: f.currency,
        sellPerSeat: f.sell.trim() === "" ? null : Number(f.sell),
        sellAdjustment: Number(f.adj) || 0,
        adjustmentReason: f.adjReason.trim(),
        priceNote: f.note.trim(),
        manualCostPerSeat: ctx.can.costs && f.cost.trim() !== "" ? Number(f.cost) : null,
        notes: f.notes.trim(),
      });
    },
    onSuccess: () => {
      toast.success("تمت إضافة النقل");
      ctx.refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإضافة"),
  });
  const perSeat = f.sell.trim() !== "" ? Number(f.sell) : (quote?.sell?.per_seat ?? null);
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="إضافة نقل (حجز كراسي)"
      submitLabel="إضافة"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="شركة النقل"
          value={f.supplier}
          onChange={(e) => {
            setF({ ...f, supplier: e.target.value });
            setQuote(null);
          }}
        >
          <option value="">اختر</option>
          {(suppliers.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="نوع المركبة"
          value={f.vehicle}
          onChange={(e) => {
            setF({ ...f, vehicle: e.target.value });
            setQuote(null);
          }}
        >
          <option value="">غير محدد</option>
          {(vehicles.data ?? [])
            .filter((v) => v.is_active)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.name_ar} ({v.seats})
              </option>
            ))}
        </SelectField>
        <TextField
          label="من"
          value={f.from}
          onChange={(e) => {
            setF({ ...f, from: e.target.value });
            setQuote(null);
          }}
          maxLength={120}
          required
        />
        <TextField
          label="إلى"
          value={f.to}
          onChange={(e) => {
            setF({ ...f, to: e.target.value });
            setQuote(null);
          }}
          maxLength={120}
          required
        />
        <TextField
          label="تاريخ الرحلة"
          type="date"
          dir="ltr"
          value={f.date}
          onChange={(e) => {
            setF({ ...f, date: e.target.value });
            setQuote(null);
          }}
          required
        />
        <TextField
          label="الوقت"
          type="time"
          dir="ltr"
          value={f.time}
          onChange={(e) => setF({ ...f, time: e.target.value })}
        />
        <NumberField
          label="عدد الكراسي"
          step="1"
          min={1}
          value={f.seats}
          onChange={(v) => setF({ ...f, seats: v })}
        />
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => {
            setF({ ...f, currency: e.target.value });
            setQuote(null);
          }}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={() => getQuote.mutate()}
        disabled={getQuote.isPending}
      >
        احسب السعر المعتمد
      </Button>
      {quote && (
        <p className="text-sm">
          {quote.sell ? (
            `سعر الكرسي المعتمد: ${formatMoney(quote.sell.per_seat, f.currency)}`
          ) : (
            <span className="text-bad">لا يوجد سعر بيع معتمد لهذا المسار.</span>
          )}
          {!quote.cost_found && (
            <span className="ms-2 text-muted-foreground">
              (التكلفة غير مسجلة؛ يسجلها فريق التعاقدات)
            </span>
          )}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <NumberField
          label="بيع الكرسي (اختياري)"
          value={f.sell}
          onChange={(v) => setF({ ...f, sell: v })}
          hint="فارغ = السعر المعتمد"
        />
        <NumberField
          label="تسوية (+/−)"
          min={-1e9}
          value={f.adj}
          onChange={(v) => setF({ ...f, adj: v })}
        />
        <TextField
          label="سبب التسوية"
          value={f.adjReason}
          onChange={(e) => setF({ ...f, adjReason: e.target.value })}
          maxLength={500}
        />
        {ctx.can.costs && (
          <NumberField
            label="تكلفة الكرسي (إن لم يوجد سعر)"
            value={f.cost}
            onChange={(v) => setF({ ...f, cost: v })}
          />
        )}
      </div>
      <TextAreaField
        label="سبب السعر المختلف"
        value={f.note}
        onChange={(e) => setF({ ...f, note: e.target.value })}
        maxLength={500}
        rows={2}
      />
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={1000}
        rows={2}
      />
      {perSeat !== null && Number(f.seats) > 0 && (
        <p className="text-sm font-medium">
          الإجمالي المتوقع:{" "}
          {formatMoney(perSeat * Number(f.seats) + (Number(f.adj) || 0), f.currency)}
        </p>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

function AddExtraDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const suppliers = useQuery(suppliersQuery(["hotel", "transport", "agency", "other"]));
  const currencies = useQuery(currenciesQuery);
  const [f, setF] = useState({
    description: "",
    supplier: "",
    date: "",
    qty: "1",
    currency: "EGP",
    sell: "",
    cost: "",
    notes: "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!f.description.trim()) throw new Error("اكتب وصف الخدمة");
      if (!(Number(f.qty) > 0) || f.sell.trim() === "") throw new Error("أدخل الكمية وسعر البيع");
      await addExtra({
        reservation: ctx.data.reservation.id,
        description: f.description.trim(),
        supplier: f.supplier || null,
        date: f.date,
        qty: Number(f.qty),
        currency: f.currency,
        sellUnit: Number(f.sell),
        costUnit: ctx.can.costs && f.cost.trim() !== "" ? Number(f.cost) : null,
        notes: f.notes.trim(),
      });
    },
    onSuccess: () => {
      toast.success("تمت إضافة الخدمة");
      ctx.refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإضافة"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="إضافة خدمة"
      submitLabel="إضافة"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <TextField
        label="الخدمة"
        value={f.description}
        onChange={(e) => setF({ ...f, description: e.target.value })}
        maxLength={300}
        required
      />
      <SelectField
        label="المورد (اختياري)"
        value={f.supplier}
        onChange={(e) => setF({ ...f, supplier: e.target.value })}
      >
        <option value="">بدون</option>
        {(suppliers.data ?? []).map((s) => (
          <option key={s.id} value={s.id}>
            {s.code} — {s.name}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="التاريخ"
          type="date"
          dir="ltr"
          value={f.date}
          onChange={(e) => setF({ ...f, date: e.target.value })}
        />
        <NumberField label="الكمية" value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => setF({ ...f, currency: e.target.value })}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
        <NumberField
          label="سعر البيع للوحدة"
          value={f.sell}
          onChange={(v) => setF({ ...f, sell: v })}
        />
        {ctx.can.costs && (
          <NumberField
            label="التكلفة للوحدة (اختياري)"
            value={f.cost}
            onChange={(v) => setF({ ...f, cost: v })}
          />
        )}
      </div>
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

// ---------------------------------------------------------------- amendments / costs
function AmendDialog({
  ctx,
  kind,
  id,
  rooms,
  onClose,
}: {
  ctx: Ctx;
  kind: LineKind;
  id: string;
  rooms: string[];
  onClose: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setVals((s) => ({ ...s, [k]: v }));
  return (
    <ActionDialog
      title="تعديل سعر البيع"
      description={
        kind === "stay"
          ? "السعر الجديد لليلة يُطبق على كل الليالي (يحل محل أسعار التقويم). يُحفظ السعر السابق والجديد في سجل الحجز، والتخفيض مسموح حتى الحد الأدنى للبيع؛ الأقل منه يحتاج موافقة المدير."
          : "يُحفظ السعر السابق والجديد في سجل الحجز. التخفيض يحتاج اعتماد الخصومات."
      }
      submitLabel="حفظ"
      needReason
      reasonLabel="سبب التعديل"
      onClose={onClose}
      extra={
        <div className="grid gap-3 sm:grid-cols-2">
          {kind === "stay" &&
            rooms.map((c) => (
              <NumberField
                key={c}
                label={`${c} بيع/ليلة الجديد`}
                value={vals[c] ?? ""}
                onChange={(v) => set(c, v)}
              />
            ))}
          {kind === "stay" && (
            <NumberField
              label="بيع الطفل/ليلة الجديد"
              value={vals["child"] ?? ""}
              onChange={(v) => set("child", v)}
            />
          )}
          {kind === "transfer" && (
            <NumberField
              label="بيع الكرسي الجديد"
              value={vals["seat"] ?? ""}
              onChange={(v) => set("seat", v)}
            />
          )}
          {kind === "extra" && (
            <NumberField
              label="سعر الوحدة الجديد"
              value={vals["unit"] ?? ""}
              onChange={(v) => set("unit", v)}
            />
          )}
          {kind !== "extra" && (
            <NumberField
              label="التسوية الجديدة (+/−)"
              min={-1e9}
              value={vals["adj"] ?? ""}
              onChange={(v) => set("adj", v)}
            />
          )}
        </div>
      }
      onSubmit={async (reason) => {
        const has = (k: string) => (vals[k] ?? "").trim() !== "";
        const values: Record<string, unknown> = {};
        if (kind === "stay") {
          const r: Record<string, number> = {};
          for (const c of rooms) if (has(c)) r[c] = Number(vals[c]);
          if (Object.keys(r).length) values["rooms"] = r;
          if (has("child")) values["child_sell_unit"] = Number(vals["child"]);
        }
        if (kind === "transfer" && has("seat")) values["sell_per_seat"] = Number(vals["seat"]);
        if (kind === "extra" && has("unit")) values["sell_unit"] = Number(vals["unit"]);
        if (kind !== "extra" && has("adj")) {
          values["sell_adjustment"] = Number(vals["adj"]);
          values["adjustment_reason"] = reason;
        }
        if (Object.keys(values).length === 0) throw new Error("أدخل قيمة واحدة على الأقل");
        await amendSell(kind, id, values, reason);
        toast.success("تم تعديل السعر");
        ctx.refresh();
      }}
    />
  );
}

function CostDialog({
  ctx,
  kind,
  id,
  rooms,
  onClose,
}: {
  ctx: Ctx;
  kind: LineKind;
  id: string;
  rooms: string[];
  onClose: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setVals((s) => ({ ...s, [k]: v }));
  return (
    <ActionDialog
      title="تسجيل / تعديل التكلفة"
      description="يُسجل في سجل التدقيق بالقيمة السابقة والجديدة."
      submitLabel="حفظ"
      needReason
      reasonLabel="السبب أو المرجع"
      onClose={onClose}
      extra={
        <div className="grid gap-3 sm:grid-cols-2">
          {kind === "stay" &&
            rooms.map((c) => (
              <NumberField
                key={c}
                label={`${c} تكلفة/ليلة`}
                value={vals[c] ?? ""}
                onChange={(v) => set(c, v)}
              />
            ))}
          {kind === "stay" && (
            <NumberField
              label="تكلفة الطفل/ليلة"
              value={vals["child"] ?? ""}
              onChange={(v) => set("child", v)}
            />
          )}
          {kind === "transfer" && (
            <NumberField
              label="تكلفة الكرسي"
              value={vals["seat"] ?? ""}
              onChange={(v) => set("seat", v)}
            />
          )}
          {kind === "extra" && (
            <NumberField
              label="تكلفة الوحدة"
              value={vals["unit"] ?? ""}
              onChange={(v) => set("unit", v)}
            />
          )}
          {kind !== "extra" && (
            <NumberField
              label="تسوية التكلفة (+/−)"
              min={-1e9}
              value={vals["adj"] ?? ""}
              onChange={(v) => set("adj", v)}
            />
          )}
        </div>
      }
      onSubmit={async (reason) => {
        const has = (k: string) => (vals[k] ?? "").trim() !== "";
        const values: Record<string, unknown> = {};
        if (kind === "stay") {
          const r: Record<string, number> = {};
          for (const c of rooms) if (has(c)) r[c] = Number(vals[c]);
          if (Object.keys(r).length) values["rooms"] = r;
          if (has("child")) values["child_cost_unit"] = Number(vals["child"]);
        }
        if (kind === "transfer" && has("seat")) values["cost_per_seat"] = Number(vals["seat"]);
        if (kind === "extra" && has("unit")) values["cost_unit"] = Number(vals["unit"]);
        if (kind !== "extra" && has("adj")) values["cost_adjustment"] = Number(vals["adj"]);
        if (Object.keys(values).length === 0) throw new Error("أدخل قيمة واحدة على الأقل");
        await setCost(kind, id, values, reason);
        toast.success("تم تسجيل التكلفة");
        ctx.refresh();
      }}
    />
  );
}

// ---------------------------------------------------------------- header & guests
function HeaderDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const r = ctx.data.reservation;
  const [f, setF] = useState({
    source: r.source,
    lead: r.lead_guest,
    adults: String(r.adults),
    children: String(r.children),
    notes: r.notes,
    ops: r.ops_notes,
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      updateReservationHeader(r.id, {
        source: f.source,
        leadGuest: f.lead.trim(),
        adults: Number(f.adults) || 0,
        children: Number(f.children) || 0,
        notes: f.notes.trim(),
        opsNotes: f.ops.trim(),
      }),
    onSuccess: () => {
      toast.success("تم الحفظ");
      ctx.refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="بيانات الحجز"
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <SelectField
        label="المصدر"
        value={f.source}
        onChange={(e) => setF({ ...f, source: e.target.value })}
      >
        {Object.entries(RESERVATION_SOURCES).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </SelectField>
      <TextField
        label="النزيل الرئيسي"
        value={f.lead}
        onChange={(e) => setF({ ...f, lead: e.target.value })}
        maxLength={200}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="البالغين"
          step="1"
          value={f.adults}
          onChange={(v) => setF({ ...f, adults: v })}
        />
        <NumberField
          label="الأطفال"
          step="1"
          value={f.children}
          onChange={(v) => setF({ ...f, children: v })}
        />
      </div>
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={2000}
        rows={2}
      />
      <TextAreaField
        label="تعليمات التشغيل"
        value={f.ops}
        onChange={(e) => setF({ ...f, ops: e.target.value })}
        maxLength={2000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

function GuestDialog({
  ctx,
  guest,
  onClose,
}: {
  ctx: Ctx;
  guest: Guest | null;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    name: guest?.full_name ?? "",
    type: (guest?.guest_type === "child" ? "child" : "adult") as "adult" | "child",
    stay: guest?.stay_id ?? "",
    phone: guest?.phone ?? "",
    notes: guest?.notes ?? "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!f.name.trim()) throw new Error("اكتب اسم النزيل");
      await saveGuest({
        reservation: ctx.data.reservation.id,
        id: guest?.id ?? null,
        stay: f.stay || null,
        name: f.name.trim(),
        type: f.type,
        phone: f.phone.trim(),
        notes: f.notes.trim(),
      });
    },
    onSuccess: () => {
      toast.success("تم الحفظ");
      ctx.refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={guest ? "تعديل نزيل" : "إضافة نزيل"}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <TextField
        label="الاسم الكامل"
        value={f.name}
        onChange={(e) => setF({ ...f, name: e.target.value })}
        maxLength={200}
        required
      />
      <CheckField
        label="طفل"
        checked={f.type === "child"}
        onChange={(v) => setF({ ...f, type: v ? "child" : "adult" })}
      />
      <SelectField
        label="الإقامة"
        value={f.stay}
        onChange={(e) => setF({ ...f, stay: e.target.value })}
      >
        <option value="">غير مربوط</option>
        {ctx.data.stays
          .filter((s) => s.status !== "cancelled")
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.accommodation?.name} — {dateAr(s.check_in)}
            </option>
          ))}
      </SelectField>
      <TextField
        label="الهاتف"
        type="tel"
        dir="ltr"
        value={f.phone}
        onChange={(e) => setF({ ...f, phone: e.target.value })}
        maxLength={40}
      />
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={500}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
