// Check-in eligibility per room (owner 2026-11-24, «ARRIVAL MANIFEST & FINANCIAL CHECK-IN» batch 1).
// The server (`public.checkin_coverage`) decides: what a room needs = its price − its share of what the
// customer pays the hotel directly (our share only; the hotel part never blocks). The money of the whole
// booking covers rooms in a fixed order (periods by date, rooms by type / number): confirmed money first,
// then transfers finance hasn't confirmed yet (these ALLOW check-in), then the planned arrival collection.
// The general manager may allow a room / the booking by exception (never on a booking he made / follows).
import { useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/features/operations/model";
import { cn } from "@/lib/utils";
import { CheckinExStatus } from "./CheckinException";

export type CoverageKind =
  | "confirmed"
  | "pending_transfer"
  | "on_arrival"
  | "gm_exception"
  | "credit"
  | "uncovered";

export type CoverageUnit = {
  room_type_id: string;
  unit_idx: number;
  name: string;
  guest: string;
  sell: number;
  required: number;
  at_hotel: number;
  covered_confirmed: number;
  covered_pending: number;
  covered_arrival: number;
  /** credit (customer's limit re-checked at check-in) — kept apart from cash */
  covered_credit?: number;
  short: number;
  coverage: CoverageKind;
  eligible: boolean;
  exception_id: string | null;
  /** already marked «سكن» */
  checked_in?: boolean;
};

export type CoveragePeriod = {
  reservation_id: string;
  ref: string;
  stage: string;
  start: string | null;
  end: string | null;
  provider: string;
  due: number;
  at_hotel: number;
  ours: number;
  units: CoverageUnit[];
};

export type Coverage = {
  reservation_id: string;
  group_id: string;
  currency: string;
  credit: boolean;
  credit_limit?: number | null;
  credit_other_exposure?: number | null;
  credit_available?: number | null;
  short: number;
  periods: CoveragePeriod[];
  can_grant?: boolean;
  can_record_cash?: boolean;
  exceptions?: {
    id: string;
    reservation_id: string;
    room_type_id: string | null;
    unit_idx: number | null;
    reason: string;
    granted_at: string;
    granted_by: string | null;
  }[];
};

export const coverageKeys = { one: (id: string) => ["hb", "coverage", id] as const };

export function coverageQuery(id: string) {
  return queryOptions({
    queryKey: coverageKeys.one(id),
    enabled: Boolean(id),
    retry: false,
    queryFn: async (): Promise<Coverage> => {
      const r = await supabase.rpc("checkin_coverage" as never, { _reservation: id } as never);
      if (r.error) throw new Error(r.error.message || "تعذر حساب تغطية الغرف");
      return r.data as unknown as Coverage;
    },
  });
}

export const COVERAGE_LABEL: Record<CoverageKind, string> = {
  confirmed: "متغطية",
  pending_transfer: "تحويل مستني تأكيد الحسابات",
  on_arrival: "هتتحصّل عند الوصول",
  gm_exception: "استثناء من المدير العام",
  credit: "على حد الكريديت",
  uncovered: "مش متغطية",
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What the check-in screens need from the server's coverage, in the shape of the older client pool:
 * `shortfall` = our share still uncovered on THIS booking line; `rest` = uncovered on the whole booking;
 * `later` = the periods after this one with an uncovered room; `atHotel` = what the customer pays the
 * hotel directly on this line (info, never blocks); `provider` = the hotel's name.
 */
export function coverageSummary(c: Coverage, id: string) {
  const at = c.periods.findIndex((p) => p.reservation_id === id);
  const short = (p: CoveragePeriod) =>
    r2(p.units.filter((u) => !u.eligible).reduce((a, u) => a + Number(u.short), 0));
  const self = at >= 0 ? c.periods[at]! : null;
  return {
    shortfall: self ? short(self) : 0,
    rest: r2(c.periods.reduce((a, p) => a + short(p), 0)),
    later: c.periods.filter((p, i) => i > at && short(p) > 0).map((p) => p.provider || p.ref),
    atHotel: self ? Number(self.at_hotel) : 0,
    ours: self ? Number(self.ours) : 0,
    provider: self?.provider ?? "",
  };
}

/** «الإجمالي X، Y يدفعها عندنا والباقي يُدفع لـ <الفندق> مباشرة» (customer-facing wording). */
export function splitText(total: number, atHotel: number, provider: string, currency: string) {
  if (!(atHotel > 0.005)) return "";
  const ours = r2(total - atHotel);
  return `الإجمالي ${formatMoney(total, currency)}، ${formatMoney(ours, currency)} تُدفع لنا والباقي ${formatMoney(atHotel, currency)} يُدفع لـ ${provider || "الفندق"} مباشرة`;
}

async function grant(id: string, unit: CoverageUnit | null, reason: string) {
  const r = await supabase.rpc(
    "checkin_exception_grant" as never,
    {
      _reservation: id,
      _room_type: unit?.room_type_id ?? null,
      _unit: unit?.unit_idx ?? null,
      _reason: reason,
    } as never,
  );
  if (r.error) throw new Error(r.error.message || "تعذر تسجيل الاستثناء");
}

async function revoke(exceptionId: string, note: string) {
  const r = await supabase.rpc(
    "checkin_exception_revoke" as never,
    { _id: exceptionId, _note: note } as never,
  );
  if (r.error) throw new Error(r.error.message || "تعذر إلغاء الاستثناء");
}

/** Rooms of this booking line with what each needs and what covers it; GM exceptions inline. */
export function CoverageRooms({ id, className }: { id: string; className?: string }) {
  const qc = useQueryClient();
  const q = useQuery(coverageQuery(id));
  const [ask, setAsk] = useState<{ unit: CoverageUnit | null } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (q.isError) return null; // server not updated yet: the older checks still apply
  if (!q.data) return <p className="text-xs text-muted-foreground">جارٍ حساب تغطية الغرف…</p>;
  const c = q.data;
  const p = c.periods.find((x) => x.reservation_id === id);
  if (!p) return null;
  const cur = c.currency;
  const whole = (c.exceptions ?? []).find((x) => x.reservation_id === id && !x.room_type_id);

  async function save() {
    setBusy(true);
    try {
      await grant(id, ask?.unit ?? null, reason.trim());
      toast.success("اتسجل الاستثناء");
      setAsk(null);
      setReason("");
      await qc.invalidateQueries({ queryKey: ["hb"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تسجيل الاستثناء");
    } finally {
      setBusy(false);
    }
  }
  async function undo(exId: string) {
    setBusy(true);
    try {
      await revoke(exId, "");
      await qc.invalidateQueries({ queryKey: ["hb"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر إلغاء الاستثناء");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={cn("space-y-2 rounded-md border p-3 text-sm", className)}
      data-testid="coverage-rooms"
    >
      <p className="font-medium">
        المطلوب منّا للتسكين: {formatMoney(p.ours, cur)}
        {p.at_hotel > 0 && (
          <span className="block text-xs font-normal text-muted-foreground">
            يُدفع لـ {p.provider || "الفندق"} مباشرة {formatMoney(p.at_hotel, cur)} — ده بين العميل
            والفندق ومش بيوقف التسكين
          </span>
        )}
      </p>
      {c.credit && c.credit_available != null && (
        <p className="text-xs text-muted-foreground">
          حد الكريديت المتاح دلوقتي (بعد حجوزاته التانية): {formatMoney(c.credit_available, cur)} —
          بيتراجع وقت التسكين، وموافقة وقت الحجز مش كفاية لوحدها
        </p>
      )}
      <ul className="divide-y rounded border">
        {p.units.map((u) => (
          <li
            key={`${u.room_type_id}:${u.unit_idx}`}
            className="flex flex-wrap items-center gap-2 px-2 py-1.5"
          >
            <span className="min-w-0 flex-1 truncate">
              {u.name} {u.unit_idx + 1}
              {u.guest ? ` · ${u.guest}` : ""}
            </span>
            <span className="tabular-nums text-xs text-muted-foreground">
              مطلوب {formatMoney(u.required, cur)}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                u.eligible ? "bg-good/15 text-good" : "bg-bad/10 text-bad",
                u.coverage === "pending_transfer" && "bg-warn/20 text-foreground",
              )}
            >
              {u.coverage === "uncovered"
                ? `ناقص ${formatMoney(u.short, cur)}`
                : COVERAGE_LABEL[u.coverage]}
            </span>
            {u.exception_id && c.can_grant && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                disabled={busy}
                onClick={() => void undo(u.exception_id!)}
              >
                ألغي الاستثناء
              </Button>
            )}
            {!u.eligible && c.can_grant && (
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={busy}
                onClick={() => setAsk({ unit: u })}
              >
                استثناء
              </Button>
            )}
          </li>
        ))}
      </ul>
      {/* everyone sees where a request stands; employees who can't grant ask the GM (owner 2026-11-27) */}
      <CheckinExStatus
        id={id}
        askable={!c.can_grant && p.units.some((u) => !u.eligible && !u.checked_in)}
        marks={p.units
          .filter((u) => !u.eligible && !u.checked_in)
          .map((u) => ({ room_type_id: u.room_type_id, unit_idx: u.unit_idx }))}
      />
      {c.can_grant && p.units.some((u) => !u.eligible) && !whole && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsk({ unit: null })}>
          استثناء للحجز كله
        </Button>
      )}
      {ask && (
        <div className="space-y-2 rounded border bg-muted/40 p-2">
          <p className="text-xs">
            {ask.unit
              ? `استثناء تسكين ${ask.unit.name} ${ask.unit.unit_idx + 1} من غير ما تتغطى`
              : "استثناء تسكين الحجز كله من غير ما يتغطى"}
          </p>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="السبب (مطلوب)"
            rows={2}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy || reason.trim().length < 3}
              onClick={() => void save()}
            >
              سجّل الاستثناء
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsk(null)}>
              رجوع
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
