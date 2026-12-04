// Pure helpers of «طلب تحويل» from the bookings sheet (owner 2026-12-05). See QuickDeposit.tsx.
import { formatMoney } from "@/features/operations/model";
import type { DepositStatus } from "./api";

export const num = (s: string) => {
  const v = Number(
    s
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/,/g, "")
      .trim(),
  );
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
};

/** What the sheet's button says for a booking line, and whether it opens the form. */
export function depositButton(s: DepositStatus | undefined): {
  label: string;
  can: boolean;
  tone: "go" | "wait" | "done" | "off";
} {
  if (!s) return { label: "", can: false, tone: "off" };
  if (s.open)
    return {
      label: `${s.open.ref} ${s.open.status === "approved" ? "مستني التحويل" : "مستني المدير"}`,
      can: false,
      tone: "wait",
    };
  if (s.status === "cancelled") return { label: "", can: false, tone: "off" };
  if (s.status === "no_cost") return { label: "التكلفة مش متسجلة", can: false, tone: "off" };
  if (s.status === "mixed") return { label: "راجع الحسابات", can: false, tone: "off" };
  if (s.room <= 0) return { label: "مدفوع كامل", can: false, tone: "done" };
  return { label: "طلب تحويل", can: true, tone: "go" };
}

/** the amount the form sends: everything still owed, or the part typed (never above it) */
export function quickAmount(mode: "full" | "part", room: number, typed: string): number | string {
  if (mode === "full") return room;
  const v = num(typed);
  if (!(v > 0)) return "اكتب المبلغ";
  if (v > room + 0.001) return `المبلغ أكبر من المستحق للمورد (${formatMoney(room, "")})`;
  return v;
}

/** the deadline starts at the supplier's day, never in the past */
export function defaultPayBy(due: string | null, today: string): string {
  if (!due) return "";
  return due < today ? today : due;
}

