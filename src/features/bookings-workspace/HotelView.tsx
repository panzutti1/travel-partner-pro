// «الفندق والإقامة» in the «كل الحجوزات» quick panel, read first (owner 2026-12-06, reference screen): the hotel and
// how it was bought, the stay in six small cards, the rooms with their night prices, «إضافات وخصومات» folded, and the
// selling / cost totals. Everything comes from the booking as booked — nothing is re-priced here. Every change is a
// small dialog (`HotelDialogs.tsx`) on the booking page's own draft, listed under «تعديلات لسه ما اتحفظتش» and saved
// by «حفظ التعديلات» with one reason (owner 2026-12-06).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BedDouble,
  CalendarDays,
  Check,
  ChevronDown,
  Handshake,
  Hotel,
  MapPin,
  Moon,
  Pencil,
  Percent,
  Plus,
  Tag,
  Trash2,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatMoney } from "@/features/operations/model";
import { coverUrl, hbKeys, type BookingDetail } from "@/features/hotel-bookings/api";
import { mealText } from "@/features/new-booking/ext-hotel-head";
import { memberTitle } from "@/features/new-booking/FollowServices";
import { hotelDeal, hotelPlace, hotelRows, shortDay } from "./model";
import { useHotelDraft } from "@/features/new-booking/hotel-draft";
import { AddonsDialog, PendingChanges, PeriodDialog, RoomDialog, StayDialog } from "./HotelDialogs";

import { AmendApprovalBanner } from "@/features/new-booking/AmendApproval";
import { PriceApprovalBanner } from "@/features/hotel-bookings/PriceApproval";
import { addonsFromPayload } from "@/features/new-booking/amend";
import type { Addons } from "@/features/new-booking/model";
import { CancelDialog } from "@/features/hotel-bookings/Pipeline";
import { CancelStateBanner } from "@/features/cancellations/CancelState";

type Open =
  | { kind: "room"; key?: string }
  | { kind: "stay" }
  | { kind: "period" }
  | { kind: "addons"; seed?: Addons };

/** a number as in the reference table (the currency is in the column title) */
const amt = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const DEAL: Record<ReturnType<typeof hotelDeal>, string> = {
  contracted: "فندق متعاقد",
  direct: "مباشر مع الفندق",
  intermediary: "عن طريق وسيط",
};

export function HotelView({
  members,
  canEdit: allowed,
}: {
  /** one hotel: its periods, by date */
  members: readonly BookingDetail[];
  canEdit: boolean;
}) {
  const { allows } = useAuth();
  const seeCost = allows("supplier_costs.view");
  const [at, setAt] = useState(0);
  const [addons, setAddons] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const qc = useQueryClient();
  const d = members[Math.min(at, members.length - 1)]!;
  // the booking page's draft of this hotel (its editor is mounted out of sight)
  const draft = useHotelDraft(d.reservation_id);
  const canEdit = allowed && draft !== null;
  const draftAt = draft ? draft.ids.indexOf(d.reservation_id) : -1;
  const deal = hotelDeal(d);
  const rows = hotelRows(d);
  const withCost = seeCost && deal === "intermediary" && rows.some((r) => r.costNight !== null);
  const ids = members.map((m) => m.reservation_id);
  const totals = useQuery({
    queryKey: ["ws", "line-totals", ...ids],
    enabled: seeCost,
    queryFn: async () => {
      const r = await supabase
        .from("reservation_line_totals")
        .select("reservation_id,cost_total,sell_total,status")
        .in("reservation_id", ids);
      if (r.error) throw r.error;
      return r.data ?? [];
    },
  });
  const cost = (totals.data ?? [])
    .filter((x) => x.reservation_id === d.reservation_id && x.status !== "cancelled")
    .reduce((a, x) => a + (Number(x.cost_total) || 0), 0);
  const img = coverUrl(d.hotel?.cover_path);
  const place = hotelPlace(d);
  const rooms = rows.reduce((a, r) => a + r.qty, 0);
  const named = (d.kind === "hotel" ? d.rooms : (d.ext_rooms ?? []))
    .flatMap((r) => r.guest_names)
    .filter((n) => n.trim()).length;
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  const meal = d.kind === "hotel" ? d.meal_plan : String(det["meal_plan"] ?? "");
  const sumSell = rows.reduce((a, r) => a + (r.sellTotal ?? 0), 0);
  const sumCost = rows.reduce((a, r) => a + (r.costTotal ?? 0), 0);
  const cur = d.currency;
  const extras = d.addons?.extras ?? [];
  const disc = Number(d.addons?.customer_discount) || 0;
  const costExtras = d.addons_cost?.extras ?? [];
  const supDisc = Number(d.addons_cost?.supplier_discount) || 0;
  const nAddons = extras.length + (disc > 0 ? 1 : 0);

  return (
    <div className="hv">
      {members.length > 1 && (
        <div className="ws-subtabs" role="tablist" aria-label="فترات الإقامة">
          {members.map((m, i) => (
            <button
              key={m.reservation_id}
              type="button"
              role="tab"
              aria-selected={i === at}
              onClick={() => setAt(i)}
            >
              <CalendarDays aria-hidden />
              الفترة {i + 1}
              <small className="num">
                {shortDay(m.check_in).slice(0, 5)} → {shortDay(m.check_out).slice(0, 5)}
              </small>
              {m.stage === "cancelled" && <small>ملغي</small>}
            </button>
          ))}
        </div>
      )}

      {/* what the GM has to decide on this period, and his answer (owner 2026-12-06: «تتأكد في توصيلها للمدير
          وردها كمان»): the booking page's own banners — the GM decides here too; the employee withdraws, or
          changes it in the small dialog and sends it again with «حفظ التعديلات» */}
      {d.stage === "cancelled" && <CancelStateBanner reservation={d.reservation_id} />}
      {d.stage === "awaiting" && (
        <PriceApprovalBanner
          reservation={d.reservation_id}
          {...(canEdit ? { onEdit: () => setOpen({ kind: "addons" }) } : {})}
        />
      )}
      <AmendApprovalBanner
        d={d}
        onEdit={(a) =>
          setOpen(a ? { kind: "addons", seed: addonsFromPayload(a) } : { kind: "addons" })
        }
      />
      {draft && draftAt >= 0 && <PendingChanges draft={draft} at={draftAt} />}

      <section className="ws-card hv-head">
        <div className="hv-row">
          <div className="hv-side">
            <div className="hv-ttlrow">
              <b className="hv-ttl">
                <BedDouble aria-hidden /> التعاقد
              </b>
              {canEdit && (
                <span className="hv-acts">
                  <button
                    type="button"
                    className="ws-btn sm"
                    onClick={() => setOpen({ kind: "stay" })}
                  >
                    <Pencil aria-hidden /> تعديل
                  </button>
                  <button
                    type="button"
                    className="ws-btn sm"
                    onClick={() => setOpen({ kind: "period" })}
                  >
                    <Plus aria-hidden /> إضافة فترة
                  </button>
                </span>
              )}
            </div>
            <span className="hv-deal" role="group" aria-label="طريقة الحجز">
              {deal === "contracted" ? (
                <span className="on">
                  <Check aria-hidden /> {DEAL.contracted}
                </span>
              ) : (
                (["direct", "intermediary"] as const).map((k) => (
                  <span key={k} className={deal === k ? "on" : ""}>
                    {deal === k ? <Check aria-hidden /> : <Handshake aria-hidden />} {DEAL[k]}
                  </span>
                ))
              )}
            </span>
          </div>
          <div className="hv-name">
            <b>{memberTitle(d) || d.hotel?.name}</b>
            {place && (
              <small>
                <MapPin aria-hidden /> {place}
              </small>
            )}
            {deal === "intermediary" && d.service?.supplier?.name && (
              <small>
                <Handshake aria-hidden /> عن طريق {d.service.supplier.name}
              </small>
            )}
          </div>
          {img ? (
            <img src={img} alt="" className="hv-ph" />
          ) : (
            <span className="hv-ph none" aria-hidden>
              <Hotel />
            </span>
          )}
        </div>
        <div className="hv-facts">
          <Fact icon={UtensilsCrossed} label="نوع الإقامة" value={mealText(meal)} />
          <Fact icon={CalendarDays} label="تاريخ الدخول" value={shortDay(d.check_in)} num />
          <Fact icon={CalendarDays} label="تاريخ الخروج" value={shortDay(d.check_out)} num />
          <Fact icon={Moon} label="عدد الليالي" value={String(d.nights)} num />
          <Fact icon={BedDouble} label="عدد الغرف" value={String(rooms)} num />
          <Fact icon={Users} label="عدد النزلاء" value={String(named)} num />
        </div>
      </section>

      <section className="ws-card ws-tbl">
        <header>
          <b>
            <BedDouble aria-hidden /> الغرف وسعر الليلة الواحدة
          </b>
        </header>
        {rows.length === 0 ? (
          <p className="muted ws-note">مفيش غرف متسجلة.</p>
        ) : (
          <div className="ws-tblwrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>الغرفة</th>
                  <th>نوع الغرفة</th>
                  <th>عدد الغرف</th>
                  {withCost && <th>تكلفة الليلة ({cur})</th>}
                  <th>سعر الليلة ({cur})</th>
                  <th>إجمالي الغرفة ({cur})</th>
                  {canEdit && <th>إجراءات</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    <td className="num muted">{i + 1}</td>
                    <td>{r.room}</td>
                    <td className="muted">{r.type || "—"}</td>
                    <td className="num">{r.qty}</td>
                    {withCost && (
                      <td className="num">
                        {r.costNight !== null ? amt(r.costNight) : "—"}
                        {r.costWeekend !== null && r.costWeekend !== r.costNight && (
                          <small className="muted">ويك إند {amt(r.costWeekend)}</small>
                        )}
                      </td>
                    )}
                    <td className="num">
                      {r.sellNight !== null ? amt(r.sellNight) : "—"}
                      {r.sellWeekend !== null && r.sellWeekend !== r.sellNight && (
                        <small className="muted">ويك إند {amt(r.sellWeekend)}</small>
                      )}
                    </td>
                    <td className="num b">{r.sellTotal !== null ? amt(r.sellTotal) : "—"}</td>
                    {canEdit && (
                      <td>
                        <button
                          type="button"
                          className="ws-ico sm"
                          aria-label={`عدّل ${r.room}`}
                          title="عدّل الغرفة"
                          onClick={() => setOpen({ kind: "room", key: r.key })}
                        >
                          <Pencil />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  <td colSpan={2}>إجمالي الغرف</td>
                  <td className="num">{rooms}</td>
                  {withCost && <td className="num muted">{amt(sumCost)}</td>}
                  <td />
                  <td className="num b">{amt(sumSell)}</td>
                  {canEdit && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {canEdit && (
          <button
            type="button"
            className="ws-btn sm hv-add"
            onClick={() => setOpen({ kind: "room" })}
          >
            <Plus aria-hidden /> إضافة غرفة
          </button>
        )}
      </section>

      <section className={`ws-card hv-fold ${addons ? "on" : ""}`}>
        <button
          type="button"
          className="hv-fold-h"
          aria-expanded={addons}
          onClick={() => setAddons((x) => !x)}
        >
          <Percent aria-hidden />
          <b>إضافات وخصومات</b>
          <small className="muted">{nAddons ? `${nAddons} بند` : "مفيش"}</small>
          <ChevronDown aria-hidden className="chev" />
        </button>
        {addons && (
          <div className="hv-fold-b">
            {nAddons === 0 && costExtras.length === 0 && supDisc <= 0 ? (
              <p className="muted">مفيش إضافات ولا خصومات على الفندق ده.</p>
            ) : (
              <dl>
                {extras.map((x, i) => (
                  <div key={`e${i}`}>
                    <dt>إضافة: {x.name}</dt>
                    <dd className="num">{formatMoney(x.sell, cur)}</dd>
                  </div>
                ))}
                {disc > 0 && (
                  <div>
                    <dt>
                      خصم للعميل
                      {d.addons?.customer_discount_reason
                        ? ` — ${d.addons.customer_discount_reason}`
                        : ""}
                    </dt>
                    <dd className="num bad">({formatMoney(disc, cur)})</dd>
                  </div>
                )}
                {seeCost &&
                  costExtras.map((x, i) => (
                    <div key={`c${i}`} className="muted">
                      <dt>تكلفة الإضافة: {x.name}</dt>
                      <dd className="num">{formatMoney(x.cost, cur)}</dd>
                    </div>
                  ))}
                {seeCost && supDisc > 0 && (
                  <div className="muted">
                    <dt>خصم من الفندق / المورد</dt>
                    <dd className="num">({formatMoney(supDisc, cur)})</dd>
                  </div>
                )}
              </dl>
            )}
            {canEdit && (
              <button
                type="button"
                className="ws-btn sm"
                onClick={() => setOpen({ kind: "addons" })}
              >
                <Pencil aria-hidden /> عدّل الإضافات والخصومات
              </button>
            )}
          </div>
        )}
      </section>

      <div className="hv-sum">
        <div>
          <small>
            إجمالي البيع <Tag aria-hidden />
          </small>
          <b className="num">{formatMoney(d.due, cur)}</b>
        </div>
        {seeCost && (
          <div>
            <small>
              إجمالي التكلفة <Wallet aria-hidden />
            </small>
            <b className="num">{totals.data ? formatMoney(cost, cur) : "…"}</b>
            {totals.data && (
              <small className={d.due - cost >= 0 ? "good" : "bad"}>
                الفرق {formatMoney(d.due - cost, cur)}
              </small>
            )}
          </div>
        )}
      </div>
      {/* cancelling = the booking page's own request (owner 2026-12-06): cancelled at once, the customer's money
          waits for finance / the GM in «الإلغاء» (they are notified, the answer comes back) */}
      {allowed && ["awaiting", "hotel_confirmation", "confirmed"].includes(d.stage) && (
        <div className="hv-cancel">
          <button type="button" className="ws-btn sm" onClick={() => setCancelling(true)}>
            <Trash2 aria-hidden /> {members.length > 1 ? "إلغاء الفترة دي" : "إلغاء الحجز"}
          </button>
        </div>
      )}
      {cancelling && (
        <CancelDialog
          b={d}
          onDone={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
          onClose={() => setCancelling(false)}
        />
      )}
      {open && draft && open.kind === "room" && (
        <RoomDialog d={d} draft={draft} rowKey={open.key} onClose={() => setOpen(null)} />
      )}
      {open && draft && open.kind === "stay" && (
        <StayDialog d={d} draft={draft} onClose={() => setOpen(null)} />
      )}
      {open && draft && open.kind === "period" && (
        <PeriodDialog draft={draft} onClose={() => setOpen(null)} />
      )}
      {open && draft && open.kind === "addons" && (
        <AddonsDialog d={d} draft={draft} seed={open.seed} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  num = false,
}: {
  icon: typeof Hotel;
  label: string;
  value: string;
  num?: boolean;
}) {
  return (
    <div className="hv-fact">
      <Icon aria-hidden />
      <span>
        <small>{label}</small>
        <b className={num ? "num" : ""}>{value || "—"}</b>
      </span>
    </div>
  );
}
