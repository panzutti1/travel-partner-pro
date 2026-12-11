import { describe, expect, it } from "vitest";
import {
  DOCS_OR,
  entitiesMatching,
  financeOr,
  inFinance,
  classify,
  describe as describeRow,
  diffLines,
  factLines,
  kindOr,
  moduleOf,
  ownLabel,
  previousPeriod,
  sensitiveOr,
  cairoDayRange,
  delta,
  type AuditRow,
} from "@/features/audit-center/model";

const row = (p: Partial<AuditRow>): AuditRow => ({
  id: 1,
  action: "md_update",
  entity: "reservations",
  entity_id: "26d30021-5303-4b57-a874-a4b2c1c6d80e",
  actor_id: null,
  created_at: "2026-12-10T14:48:38Z",
  details: {},
  ...p,
});

describe("audit center: words, never table names", () => {
  it("names a status change in business words", () => {
    const r = row({
      details: { changes: { status: { before: "pending_confirmation", after: "confirmed" } } },
    });
    const c = classify(r);
    expect(c.kind).toBe("confirm");
    expect(c.verb).toBe("أكّد");
    expect(describeRow(r, { label: "R26-00039", noun: "حجز" }, "ar")).toBe(
      "تم تأكيد حجز R26-00039",
    );
    expect(describeRow(r, null, "ar")).not.toMatch(/md_|reservations/);
  });

  it("a reversed voucher is sensitive, a plain booking note edit is not", () => {
    const rev = row({
      entity: "fin_documents",
      details: { changes: { status: { before: "posted", after: "reversed" } } },
    });
    expect(classify(rev)).toMatchObject({ kind: "reverse", sensitive: true });
    const note = row({ details: { changes: { notes: { before: "", after: "x" } } } });
    expect(classify(note)).toMatchObject({ kind: "update", sensitive: false });
    const price = row({
      entity: "reservation_extras",
      details: { changes: { sell_unit: { before: 1, after: 2 } } },
    });
    expect(classify(price).sensitive).toBe(true);
  });

  it("named business actions, deletes and permissions", () => {
    expect(classify(row({ action: "party_delete", entity: "parties" }))).toMatchObject({
      kind: "delete",
      sensitive: true,
    });
    expect(classify(row({ action: "access_user_page", entity: "profiles" }))).toMatchObject({
      kind: "permission",
      sensitive: true,
    });
    expect(classify(row({ action: "something_new", entity: "x" }))).toMatchObject({
      kind: "other",
      known: false,
    });
    expect(moduleOf("fin_allocations")).toBe("finance");
    expect(moduleOf("zz_unknown")).toBe("other");
  });
});

describe("before / after", () => {
  it("shows only stored values, translated, uuids named or hidden", () => {
    const r = row({
      details: {
        changes: {
          status: { before: "pending_confirmation", after: "confirmed" },
          owner_id: { before: null, after: "1487e249-16a8-4f8b-a0d9-50df4d2e7a57" },
          idempotency_key: { before: "a", after: "b" },
        },
      },
    });
    const lines = diffLines(r, {
      lang: "ar",
      canSeeCost: true,
      names: { "1487e249-16a8-4f8b-a0d9-50df4d2e7a57": "بسمة الشريف" },
    });
    expect(lines.map((l) => l.label)).toEqual(["الحالة", "مسؤول الحجز"]);
    expect(lines[0]).toMatchObject({ before: "مستني التأكيد", after: "مؤكد" });
    expect(lines[1]).toMatchObject({ before: "—", after: "بسمة الشريف" });
  });

  it("opens nested details and hides cost from who may not see it", () => {
    const r = row({
      entity: "reservation_extras",
      details: {
        changes: {
          details: {
            before: { trip: "الفيوم", unit_cost: "300" },
            after: { trip: "الأقصر", unit_cost: "350" },
          },
        },
      },
    });
    const open = diffLines(r, { lang: "ar", canSeeCost: true });
    expect(open.find((l) => l.key === "details.trip")).toMatchObject({
      before: "الفيوم",
      after: "الأقصر",
    });
    const hidden = diffLines(r, { lang: "ar", canSeeCost: false });
    expect(hidden.find((l) => l.key === "details.unit_cost")).toMatchObject({
      masked: true,
      after: "مخفي",
    });
    const costRow = row({
      entity: "reservation_extra_costs",
      details: { changes: { cost_unit: { before: 1, after: 2 } } },
    });
    expect(diffLines(costRow, { lang: "ar", canSeeCost: false })[0]?.after).toBe("مخفي");
  });

  it("inserts have facts, no invented previous value", () => {
    const r = row({
      action: "md_insert",
      entity: "parties",
      details: {
        key: "CRP-0073",
        changes: {
          id: "x",
          code: "CRP-0073",
          name: "مدرسة نيو سمارت",
          name_key: "k",
          is_customer: true,
        },
      },
    });
    expect(diffLines(r, { lang: "ar", canSeeCost: true })).toEqual([]);
    const f = factLines(r, { lang: "ar", canSeeCost: true });
    expect(f.map((x) => x.key)).toEqual(["code", "name", "is_customer"]);
    expect(ownLabel(r)).toBe("CRP-0073 مدرسة نيو سمارت");
  });
});

describe("filters and comparisons", () => {
  it("server filter strings are balanced and cover every kind", () => {
    for (const s of [
      sensitiveOr(),
      kindOr("create"),
      kindOr("update"),
      kindOr("delete"),
      kindOr("other"),
    ]) {
      expect(s.split("(").length).toBe(s.split(")").length);
      expect(s.length).toBeGreaterThan(5);
    }
    expect(kindOr("update")).toContain("details->changes->status.is.null");
  });

  it("no comparison before the log existed", () => {
    expect(previousPeriod("2026-12-07", "2026-12-11", "2026-11-30")).toEqual({
      from: "2026-12-02",
      to: "2026-12-06",
    });
    expect(previousPeriod("2026-12-05", "2026-12-11", "2026-11-30")).toBeNull();
    expect(previousPeriod("2026-12-05", "2026-12-11", "2026-12-01")).toBeNull();
    expect(delta(10, null)).toBeNull();
    expect(delta(10, 0)).toBeNull();
    expect(delta(15, 10)).toBe(50);
  });

  it("Cairo day boundaries", () => {
    expect(cairoDayRange("2026-12-11")).toEqual([
      "2026-12-10T22:00:00.000Z",
      "2026-12-11T22:00:00.000Z",
    ]);
  });
});

describe("tables audited since 20261211135723_audit_coverage", () => {
  it("a booking stage change reads like the status", () => {
    const sent = row({
      entity: "hotel_bookings",
      entity_id: null,
      details: { changes: { stage: { before: "awaiting", after: "hotel_confirmation" } } },
    });
    expect(classify(sent)).toMatchObject({
      kind: "update",
      verb: "بعت للفندق / المورد",
      sensitive: false,
    });
    const cancelled = row({
      entity: "hotel_bookings",
      entity_id: null,
      details: { changes: { stage: { before: "confirmed", after: "cancelled" } } },
    });
    expect(classify(cancelled)).toMatchObject({ kind: "cancel", sensitive: true });
    expect(moduleOf("hotel_bookings")).toBe("bookings");
  });

  it("GM decisions, executed transfers and cheques are sensitive", () => {
    const ok = row({
      entity: "price_approvals",
      details: { changes: { status: { before: "pending", after: "approved" } } },
    });
    expect(classify(ok)).toMatchObject({ kind: "approve", sensitive: true });
    const paid = row({
      entity: "transfer_requests",
      details: { changes: { status: { before: "approved", after: "executed" } } },
    });
    expect(classify(paid)).toMatchObject({ kind: "financial", sensitive: true });
    expect(classify(row({ action: "md_insert", entity: "customer_cheques" })).sensitive).toBe(true);
  });

  it("a delete written by the new trigger keeps the row in changes", () => {
    const del = row({
      action: "md_delete",
      entity: "reservation_guests",
      details: {
        key: "g",
        changes: { full_name: "منى", age: 30 },
        parent: { reservation_id: "x" },
      },
    });
    expect(classify(del)).toMatchObject({ kind: "delete", sensitive: true });
    expect(factLines(del, { lang: "ar", canSeeCost: true }).map((f) => f.key)).toEqual([
      "full_name",
      "age",
    ]);
    const old = row({
      action: "md_delete",
      entity: "stay_rate_rooms",
      details: { before: { weekday_price: 900 } },
    });
    expect(factLines(old, { lang: "ar", canSeeCost: true }).map((f) => f.key)).toEqual([
      "weekday_price",
    ]);
  });

  it("server filters cover stage the same way", () => {
    expect(kindOr("cancel")).toContain("details->changes->stage->>after.in.(cancelled)");
    expect(sensitiveOr()).toContain("details->changes->stage->>after.in.");
    for (const s of [kindOr("update"), kindOr("financial"), sensitiveOr()])
      expect(s.split("(").length).toBe(s.split(")").length);
  });
});

describe("reference page wording and cards", () => {
  it("passive Arabic descriptions, English unchanged", () => {
    const rec = { label: "R26-00023", noun: "حجز" };
    expect(describeRow(row({ action: "md_insert" }), rec, "ar")).toBe("تم إنشاء حجز R26-00023");
    expect(
      describeRow(row({ details: { changes: { notes: { before: "", after: "x" } } } }), rec, "ar"),
    ).toBe("تم تعديل بيانات حجز R26-00023 — ملاحظات");
    expect(
      describeRow(
        row({
          entity: "hotel_bookings",
          details: { changes: { stage: { before: "awaiting", after: "hotel_confirmation" } } },
        }),
        rec,
        "ar",
      ),
    ).toBe("تم إرسال حجز R26-00023 للفندق");
    expect(describeRow(row({ action: "md_delete", entity: "reservation_guests" }), rec, "ar")).toBe(
      "تم حذف نزيل في حجز R26-00023",
    );
    expect(
      describeRow(row({ action: "md_insert" }), { label: "R26-00023", noun: "booking" }, "en"),
    ).toBe("Created booking R26-00023");
    expect(
      describeRow(
        row({ action: "party_opening", entity: "parties" }),
        { label: "CRP-1 x", noun: "" },
        "ar",
      ),
    ).toBe("سجّل رصيد افتتاحي — CRP-1 x");
  });

  it("card filters use the real tables", () => {
    expect(DOCS_OR).toContain("entity.eq.fin_documents");
    expect(financeOr()).toContain("fin_allocations");
    expect(financeOr()).toContain("party_offset");
    expect(inFinance(row({ action: "md_insert", entity: "fin_documents" }))).toBe(true);
    expect(inFinance(row({ action: "md_insert", entity: "reservations" }))).toBe(false);
  });

  it("description search finds tables by their words", () => {
    expect(entitiesMatching("حجز")).toContain("reservations");
    expect(entitiesMatching("شيك")).toEqual(
      expect.arrayContaining(["supplier_cheques", "customer_cheques"]),
    );
    expect(entitiesMatching("x")).toEqual([]);
  });
});
