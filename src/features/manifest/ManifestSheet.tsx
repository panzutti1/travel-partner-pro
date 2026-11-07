// The manifest page sent to a hotel / company as PDF: A4, right-to-left, company letterhead, one
// section per hotel or company, one row per room / service. No selling prices — only what the guest
// pays at the hotel.
import { logoUrl, type Company } from "@/features/company/api";
import { dateAr } from "@/features/operations/model";
import { SUPPLIER_HEAD, guestLines, detailText, typeLabel, type ProviderGroup } from "./model";

const INK = "#18231F";

export function ManifestSheet({
  groups,
  company,
  from,
  to,
}: {
  groups: readonly ProviderGroup[];
  company: Company;
  from: string;
  to: string;
}) {
  const brand = company.brand_color || "#1F4A33";
  const logo = logoUrl(company.logo_path);
  const contact = company.whatsapp || company.phone;
  return (
    <div dir="rtl" className="vx-paper bg-white px-10 py-9" style={{ width: 794, color: INK }}>
      <div
        className="flex items-center justify-between border-b-[3px] pb-4"
        style={{ borderColor: brand }}
      >
        <div className="flex items-center gap-3">
          {logo && (
            <img
              src={logo}
              alt=""
              className="size-11 rounded-lg object-contain"
              crossOrigin="anonymous"
            />
          )}
          <div>
            <div className="text-[17px] font-bold">{company.name}</div>
            {contact && (
              <div className="text-[11px] text-[#5E6B65]" dir="ltr">
                {contact}
              </div>
            )}
          </div>
        </div>
        <div className="text-end">
          <div className="text-[22px] font-extrabold" style={{ color: brand }}>
            كشف وصول
          </div>
          <div className="text-[12px] text-[#5E6B65]">
            {from === to ? dateAr(from) : `من ${dateAr(from)} إلى ${dateAr(to)}`}
          </div>
        </div>
      </div>

      {groups.map((g) => {
        const rows = g.rows.flatMap((r) => guestLines(r).map((x, i) => ({ r, x, first: i === 0 })));
        const total = Object.entries(g.atHotel);
        return (
          <section key={g.key} className="mt-6 break-inside-avoid">
            <div className="mb-2 flex items-baseline justify-between">
              <div className="text-[16px] font-bold">
                {g.provider}{" "}
                <span className="text-[12px] font-normal text-[#5E6B65]">
                  (
                  {typeLabel(
                    g.type === "hotel_external" ? "hotel" : g.type,
                    g.type === "hotel_external",
                  )}
                  )
                </span>
              </div>
              <div className="text-[12px] text-[#5E6B65]">
                {g.rows.length} حجز · {g.rooms} {g.type.startsWith("hotel") ? "غرفة" : "فرد"}
              </div>
            </div>
            <table className="w-full border-collapse text-[10.5px] leading-snug">
              <thead>
                <tr style={{ background: brand, color: "#fff" }}>
                  {SUPPLIER_HEAD.filter((h) => h !== "التليفون").map((h) => (
                    <th key={h} className="px-1.5 py-1.5 text-start font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ r, x, first }, i) => (
                  <tr key={`${r.reservation_id}-${i}`} className={i % 2 ? "bg-[#F4F6F5]" : ""}>
                    <td className="whitespace-nowrap px-1.5 py-1 align-top tabular-nums">
                      {first ? dateAr(r.start) : ""}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-1 align-top tabular-nums">
                      {first ? dateAr(r.end) : ""}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-1 align-top" dir="ltr">
                      {first ? r.ref : ""}
                    </td>
                    <td className="px-1.5 py-1 align-top" dir="ltr">
                      {first ? r.confirmation_no : ""}
                    </td>
                    <td className="px-1.5 py-1 align-top">{x.room}</td>
                    <td className="px-1.5 py-1 align-top font-semibold">
                      <bdi>{x.names || "—"}</bdi>
                      {x.phone && (
                        <span className="block font-normal text-[#5E6B65]" dir="ltr">
                          {x.phone}
                        </span>
                      )}
                    </td>
                    <td className="px-1.5 py-1 align-top">{x.kids}</td>
                    <td className="px-1.5 py-1 align-top">{first ? detailText(r) : ""}</td>
                    <td className="px-1.5 py-1 align-top">{x.note || (first ? r.notes : "")}</td>
                    <td className="whitespace-nowrap px-1.5 py-1 align-top font-bold text-[#A8661B] tabular-nums">
                      {first && r.at_hotel > 0 && !r.at_hotel_recorded
                        ? `${r.at_hotel.toLocaleString("en-US")} ${r.currency}`
                        : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {total.length > 0 && (
              <div className="mt-1.5 text-end text-[12px] font-bold">
                إجمالي يدفع عندكم:{" "}
                <span className="text-[#A8661B] tabular-nums">
                  {total.map(([c, v]) => `${v.toLocaleString("en-US")} ${c}`).join(" + ")}
                </span>
              </div>
            )}
          </section>
        );
      })}

      <div className="mt-8 border-t pt-3 text-[10.5px] text-[#5E6B65]">
        برجاء مراجعة الكشف وإبلاغنا بأي ملاحظة، وإبلاغنا فورًا لو حد من الضيوف ما وصلش.
      </div>
    </div>
  );
}
