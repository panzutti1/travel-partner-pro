// «تصدير Excel» of the activity log: one row per activity, the same words as the screen (exceljs loaded lazily).
import type { PeopleData, Resolved } from "./api";
import {
  KINDS,
  MODULES,
  actorName,
  classify,
  describe,
  diffLines,
  moduleOf,
  type AuditRow,
  type Lang,
} from "./model";

export async function auditWorkbook(
  rows: AuditRow[],
  records: Resolved["records"],
  data: PeopleData,
  lang: Lang,
  canSeeCost: boolean,
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const en = lang === "en";
  const ws = wb.addWorksheet(en ? "Activity" : "سجل النشاط", {
    views: [{ rightToLeft: !en, state: "frozen", ySplit: 1 }],
  });
  const head = en
    ? [
        "ID",
        "Date & time (Cairo)",
        "Employee",
        "Role",
        "Action",
        "Action type",
        "Module",
        "Record",
        "Record type",
        "Description",
        "Sensitive",
        "Status",
        "Changes (before → after)",
      ]
    : [
        "رقم النشاط",
        "التاريخ والوقت (القاهرة)",
        "الموظف",
        "الدور",
        "الإجراء",
        "نوع الإجراء",
        "القسم",
        "السجل",
        "نوع السجل",
        "الوصف",
        "حساسة",
        "الحالة",
        "التغييرات (قبل ← بعد)",
      ];
  ws.addRow(head);
  const top = ws.getRow(1);
  top.font = { bold: true, color: { argb: "FFFFFFFF" } };
  top.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
  for (const r of rows) {
    const c = classify(r, lang);
    const rec = records[r.id];
    const p = r.actor_id ? data.people[r.actor_id] : undefined;
    const role =
      p?.roles.map((x) => (en ? x.replace(/_/g, " ") : (data.roles[x] ?? x))).join("، ") ?? "";
    const m = moduleOf(r.entity);
    const changes = diffLines(r, { lang, canSeeCost })
      .map((d) => `${d.label}: ${d.before} ${en ? "→" : "←"} ${d.after}`)
      .join("\n");
    ws.addRow([
      r.id,
      new Date(r.created_at).toLocaleString(en ? "en-GB" : "ar-EG", { timeZone: "Africa/Cairo" }),
      actorName(r.actor_id, data.people, lang),
      role,
      c.verb,
      en ? KINDS[c.kind][1] : KINDS[c.kind][0],
      en ? MODULES[m][1] : MODULES[m][0],
      rec?.label ?? "",
      rec?.noun ?? "",
      describe(r, rec ?? null, lang),
      c.sensitive ? (en ? "Yes" : "نعم") : "",
      en ? "Done" : "تمت",
      changes,
    ]);
  }
  const widths = [10, 22, 22, 18, 22, 16, 20, 26, 22, 48, 10, 10, 60];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.getColumn(13).alignment = { wrapText: true, vertical: "top" };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
