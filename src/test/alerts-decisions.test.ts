import { describe, expect, it } from "vitest";
import {
  ALERT_DEFAULTS,
  ALERT_FIELDS,
  ALL_KINDS,
  addDays,
  alertCount,
  decisionCounts,
  decisionProblem,
  decisionTone,
  demoAlerts,
  openDecision,
  subjectLabel,
  type Decision,
} from "@/features/strategy/alerts";

const dec = (p: Partial<Decision>): Decision => ({
  id: "d1",
  kind: "debt",
  key: "c1",
  label: "شركة",
  snapshot: null,
  decision: "نكلمه",
  assignee_id: null,
  assignee: null,
  review_on: "2026-12-05",
  status: "open",
  outcome: null,
  created_at: "2026-11-29T10:00:00Z",
  by: null,
  closed_at: null,
  closed_by: null,
  alert_active: true,
  late: false,
  ...p,
});

describe("alerts and decisions", () => {
  it("lists eight alerts, each with its thresholds and defaults", () => {
    expect(ALL_KINDS).toHaveLength(8);
    for (const k of ALL_KINDS) {
      expect(ALERT_FIELDS[k].length).toBeGreaterThan(0);
      for (const f of ALERT_FIELDS[k]) expect(ALERT_DEFAULTS[k][f.key]).toBeTypeOf("number");
    }
  });

  it("counts every alert the answer carries", () => {
    const a = demoAlerts();
    expect(alertCount(a)).toBe(3);
    expect(alertCount({ ...a, cost_loss: [{} as never, {} as never] })).toBe(5);
  });

  it("finds the open decision of an item", () => {
    const ds = [dec({}), dec({ id: "d2", status: "closed", key: "c2" })];
    expect(openDecision(ds, "debt", "c1")?.id).toBe("d1");
    expect(openDecision(ds, "debt", "c2")).toBeUndefined();
    expect(openDecision(ds, "stopped_customer", "c1")).toBeUndefined();
    expect(openDecision(ds, "debt", undefined)).toBeUndefined();
  });

  it("marks late, solved and done", () => {
    expect(decisionTone(dec({}))).toBe("open");
    expect(decisionTone(dec({ late: true }))).toBe("late");
    expect(decisionTone(dec({ late: true, alert_active: false }))).toBe("solved");
    // an alert switched off says nothing: still late
    expect(decisionTone(dec({ late: true, alert_active: null }))).toBe("late");
    expect(decisionTone(dec({ kind: "general", alert_active: false, late: true }))).toBe("late");
    expect(decisionTone(dec({ status: "closed" }))).toBe("done");
    expect(
      decisionCounts([
        dec({ late: true }),
        dec({ alert_active: false }),
        dec({ status: "cancelled" }),
      ]),
    ).toEqual({ open: 2, late: 1, solved: 1 });
  });

  it("checks the decision form", () => {
    const t = "2026-11-29";
    expect(decisionProblem({ decision: "ok", review_on: t }, t)).toBe("اكتب القرار");
    expect(decisionProblem({ decision: "نكلمه", review_on: "" }, t)).toBe("اختار موعد المراجعة");
    expect(decisionProblem({ decision: "نكلمه", review_on: "2026-11-28" }, t)).toMatch("النهارده");
    expect(decisionProblem({ decision: "نكلمه", review_on: addDays(t, 400) }, t)).toMatch("سنة");
    expect(decisionProblem({ decision: "نكلمه", review_on: addDays(t, 7) }, t)).toBeNull();
    expect(addDays("2026-11-29", 3)).toBe("2026-12-02");
  });

  it("names the subject of a decision", () => {
    expect(subjectLabel("debt", { customer: "شركة النيل" })).toBe("شركة النيل");
    expect(subjectLabel("unclosed_booking", { ref: "R26-1", customer: "أحمد" })).toBe(
      "R26-1 — أحمد",
    );
    expect(subjectLabel("falling_sales", { segment: "company" })).toBe("الشركة كلها");
    expect(subjectLabel("supplier_owed", { supplier: "فندق" })).toBe("فندق");
    expect(subjectLabel("delayed_target", { metric: "sales", label: "مها" })).toMatch("مها");
  });
});
