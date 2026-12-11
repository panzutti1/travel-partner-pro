// CRM «تصدير Excel» (2026-12-11): the leads shown on the list, and the report's tables — the screen's words,
// exceljs loaded lazily. Nothing here reads more than the screen already has.
import type { CrmReport, Lead } from "./model";
import { pct } from "./model";

type Words = {
  stage: (s: Lead["stage"]) => string;
  outcome: (o: string) => string;
  kind: (k: Lead["kind"]) => string;
  en: boolean;
};

const cairo = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        timeZone: "Africa/Cairo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

async function book(en: boolean) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: (string | number)[][]) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: !en, state: "frozen", ySplit: 1 }] });
    ws.addRow(head);
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDEEE5" } };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c, i) => {
      const w = Math.max(
        10,
        ...[head[i] ?? "", ...rows.map((r) => String(r[i] ?? ""))].map((x) => x.length + 2),
      );
      c.width = Math.min(48, w);
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  };
  return { wb, sheet };
}

export async function leadsWorkbook(leads: readonly Lead[], w: Words): Promise<Blob> {
  const { wb, sheet } = await book(w.en);
  const head = w.en
    ? [
        "Company / person",
        "Type",
        "Contact",
        "Job",
        "Phone",
        "Phone 2",
        "Email",
        "City",
        "Source",
        "Interest",
        "Stage",
        "Owner",
        "Calls",
        "Last contact",
        "Last result",
        "Next follow-up",
        "Reason",
        "Added",
      ]
    : [
        "الجهة / الشخص",
        "النوع",
        "المسؤول",
        "وظيفته",
        "التليفون",
        "تليفون تاني",
        "الإيميل",
        "المدينة",
        "المصدر",
        "مهتم بإيه",
        "المرحلة",
        "الموظف المسؤول",
        "المكالمات",
        "آخر تواصل",
        "آخر نتيجة",
        "المتابعة القادمة",
        "السبب",
        "اتضاف",
      ];
  sheet(
    w.en ? "Leads" : "العملاء المحتملين",
    head,
    leads.map((l) => [
      l.company,
      w.kind(l.kind),
      l.contact_name,
      l.contact_job,
      l.phone,
      l.phone2,
      l.email,
      l.city,
      l.source,
      l.interest,
      w.stage(l.stage),
      l.owner_name ?? "",
      l.calls,
      cairo(l.last_call_at),
      l.last_outcome ? w.outcome(l.last_outcome) : "",
      cairo(l.next_call_at),
      l.lost_reason,
      cairo(l.created_at),
    ]),
  );
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export async function reportWorkbook(r: CrmReport, w: Words, period: string): Promise<Blob> {
  const { wb, sheet } = await book(w.en);
  sheet(
    w.en ? "Team" : "أداء الفريق",
    w.en
      ? [
          "Employee",
          "Calls",
          "Answered",
          "No answer",
          "Contacted",
          "Interested",
          "Not interested",
          "Quotes",
          "Won",
          "Conversion %",
          "Open",
          "Overdue",
        ]
      : [
          "الموظف",
          "مكالمات",
          "ردّوا",
          "مردوش",
          "عملاء اتكلموا",
          "مهتمين",
          "مش مهتمين",
          "عروض",
          "اتحولوا",
          "التحويل %",
          "مفتوحين",
          "متأخر",
        ],
    r.staff.map((s) => [
      s.name,
      s.calls,
      s.answered,
      s.no_answer,
      s.leads_called,
      s.interested,
      s.not_interested,
      s.quotes,
      s.won,
      pct(s.won, s.leads_called),
      s.open,
      s.due,
    ]),
  );
  sheet(
    w.en ? "Stages" : "المراحل",
    w.en ? ["Stage", "Leads"] : ["المرحلة", "العدد"],
    (Object.entries(r.stages) as [Lead["stage"], number][]).map(([k, n]) => [w.stage(k), n]),
  );
  sheet(
    w.en ? "Sources" : "المصادر",
    w.en
      ? ["Source", "Leads", "Won", "Open", "Conversion %"]
      : ["المصدر", "العدد", "اتحولوا", "مفتوحين", "التحويل %"],
    r.sources.map((s) => [
      s.source || (w.en ? "No source" : "من غير مصدر"),
      s.leads,
      s.won,
      s.open,
      pct(s.won, s.leads),
    ]),
  );
  sheet(
    w.en ? "Reasons" : "أسباب عدم الاهتمام",
    w.en ? ["Reason", "Count"] : ["السبب", "العدد"],
    r.reasons.map((x) => [x.reason, x.count]),
  );
  sheet(w.en ? "Period" : "الفترة", [w.en ? "Period" : "الفترة"], [[period]]);
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
