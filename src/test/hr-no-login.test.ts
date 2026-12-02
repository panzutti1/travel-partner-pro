import { describe, expect, it } from "vitest";
import { MARK_WORD, markable, type Employee } from "@/features/hr/model";

const emp = (p: Partial<Employee>): Employee =>
  ({ user_id: "x", name: "x", email: "", job_title: null, avatar_path: null, is_active: true, employee_no: null, hire_date: null,
     manager_id: null, manager: null, department: "", phone: "", emergency_name: "", emergency_phone: "", contract_type: "permanent",
     probation_end: null, status: "active", end_date: null, notes: "",
     balance: { annual_total: 21, annual_used: 0, casual_total: 7, casual_used: 0, sick_used: 0, unpaid_used: 0, hire_known: null },
     ...p }) as Employee;

describe("employees without an account (owner 2026-12-02)", () => {
  const list = [
    emp({ user_id: "a", name: "سواق", no_login: true, attendance_by: "me" }),
    emp({ user_id: "b", name: "أوفيس بوي", no_login: true, attendance_by: "other" }),
    emp({ user_id: "c", name: "موظف عادي", attendance_by: "me" }),
    emp({ user_id: "d", name: "مشي", no_login: true, attendance_by: "me", status: "terminated" }),
  ];
  it("the responsible employee marks only his own no-login staff, still working", () => {
    expect(markable(list, "me", false).map((e) => e.user_id)).toEqual(["a"]);
  });
  it("HR / the GM may mark every no-login employee still working", () => {
    expect(markable(list, "hr", true).map((e) => e.user_id)).toEqual(["a", "b"]);
  });
  it("names the old and new state in the log", () => {
    expect(MARK_WORD.auto).toContain("حاضر");
    expect(MARK_WORD.absent).toBe("غايب");
  });
});
