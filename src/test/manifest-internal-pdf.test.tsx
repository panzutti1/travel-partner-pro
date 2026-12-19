// «PDF داخلي» (owner 2026-12-19): the internal manifest in the hotel PDF's design, with the internal columns.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InternalManifestSheet } from "@/features/manifest/InternalManifestSheet";
import { byProvider, INTERNAL_HEAD, type ManifestRow } from "@/features/manifest/model";
import type { Company } from "@/features/company/api";

const base: ManifestRow = {
  reservation_id: "r1",
  ref: "R1",
  group_id: null,
  kind: "hotel",
  stage: "confirmed",
  service_kind: "hotel",
  external: false,
  provider_id: "h1",
  provider: "Tolip",
  provider_phone: "0100",
  supplier: null,
  city: "العلمين",
  title: "Tolip",
  start: "2026-11-05",
  end: "2026-11-08",
  nights: 3,
  meal_plan: "BB",
  details: {},
  persons: null,
  names: null,
  rooms: [
    {
      name: "دبل",
      qty: 2,
      guest_names: ["أحمد سمير", "منى علي"],
      guest_phones: ["0101", null],
      child_ages: [[7], []],
    },
  ],
  confirmation_no: "HC-1",
  notes: "",
  customer: "شركة النيل",
  customer_phone: "0122",
  customer_mode: "cash",
  currency: "EGP",
  due: 20000,
  paid: 10000,
  outstanding: 10000,
  at_hotel: 3000,
  at_hotel_recorded: false,
  on_arrival: 0,
  arrival_account: null,
  checked_in_at: null,
  no_show_at: null,
  no_show_note: "",
  created_by_name: "منى",
};

const company = {
  name: "لوكيشن ترافيل",
  name_en: "Location Travel",
  phone: "0100",
  whatsapp: null,
  logo_path: null,
} as unknown as Company;

const html = (rows: ManifestRow[]) =>
  renderToStaticMarkup(
    <InternalManifestSheet
      groups={byProvider(rows)}
      company={company}
      from="2026-11-05"
      to="2026-11-08"
    />,
  );

describe("internal manifest PDF", () => {
  it("draws the internal columns on the hotel paper, landscape", () => {
    const out = html([base]);
    expect(out).toContain("vxmf land");
    expect(out).toContain("كشف داخلي");
    for (const h of INTERNAL_HEAD) expect(out).toContain(`>${h}<`);
    expect(out).toContain("للاستخدام الداخلي فقط");
    expect(out).toContain(base.customer as string);
  });

  it("lays many rows on several pages and repeats the group head", () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      ...base,
      reservation_id: `r${i}`,
      ref: `R${i}`,
    }));
    const out = html(rows);
    const pages = out.match(/data-pdf-page/g)?.length ?? 0;
    expect(pages).toBeGreaterThan(2);
    expect(out).toContain(`صفحة ${pages} من ${pages}`);
    expect(out).toContain("— تابع");
  });

  it("adds a grand total only when there is more than one hotel", () => {
    expect(html([base])).not.toContain("الإجمالي الكلي");
    const other = { ...base, reservation_id: "r2", provider_id: "h2", provider: "Rixos" };
    expect(html([base, other])).toContain("الإجمالي الكلي");
  });
});
