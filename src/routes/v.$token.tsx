import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, CircleAlert, LoaderCircle, XCircle } from "lucide-react";
import { logoUrl } from "@/features/company/api";
import { verifyQuery } from "@/features/vouchers/api";
import { KIND_TITLE, STATUS, dateText, dateTimeText } from "@/features/vouchers/model";

// Behind the voucher's QR (no login): proves a voucher is real and still valid. Shows only the number,
// status, dates, the service name and the guest's initials — never the full content.
export const Route = createFileRoute("/v/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Voucher check · التحقق من الفاوتشر" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: VerifyPage,
});

function VerifyPage() {
  const { token } = Route.useParams();
  const q = useQuery(verifyQuery(token));
  const r = q.data;
  const valid = r?.found && r.is_current && r.status !== "cancelled";
  const tone = !r?.found ? "#A12A2A" : valid ? STATUS[r.status].tone : "#A12A2A";
  return (
    <main dir="rtl" className="vx-paper min-h-screen bg-[#F4F6F8] px-4 py-10 text-[#16202A]">
      <div className="mx-auto max-w-md overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
        {q.isLoading ? (
          <p className="flex items-center justify-center gap-2 p-10 text-sm text-[#5D6773]">
            <LoaderCircle className="size-4 animate-spin" /> جاري التحقق… Checking…
          </p>
        ) : q.error || !r ? (
          <p className="p-8 text-center text-sm">
            تعذر التحقق دلوقتي — حاول تاني. Could not check right now.
          </p>
        ) : !r.found ? (
          <div className="p-8 text-center">
            <XCircle className="mx-auto size-12" style={{ color: tone }} />
            <h1 className="mt-3 text-xl font-bold">فاوتشر غير معروف</h1>
            <p className="text-sm text-[#5D6773]" dir="ltr">
              Unknown voucher — this code was not issued by us.
            </p>
          </div>
        ) : (
          <>
            {r.company && (
              <div className="flex items-center gap-3 border-b px-5 py-4">
                {r.company.logo_path && (
                  <img
                    src={logoUrl(r.company.logo_path) ?? ""}
                    alt=""
                    className="size-10 object-contain"
                  />
                )}
                <div>
                  <div className="font-bold">{r.company.name}</div>
                  {r.company.name_en && (
                    <div className="text-xs text-[#5D6773]" dir="ltr">
                      {r.company.name_en}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="px-5 py-6 text-center" style={{ background: `${tone}0F` }}>
              {valid ? (
                <BadgeCheck className="mx-auto size-12" style={{ color: tone }} />
              ) : (
                <CircleAlert className="mx-auto size-12" style={{ color: tone }} />
              )}
              <h1 className="mt-2 text-xl font-bold" style={{ color: tone }}>
                {valid
                  ? `فاوتشر سليم — ${STATUS[r.status].ar}`
                  : r.status === "cancelled" || r.current_status === "cancelled"
                    ? "الفاوتشر ده ملغي"
                    : "نسخة قديمة — فيه نسخة أحدث"}
              </h1>
              <p className="text-sm" style={{ color: tone }} dir="ltr">
                {valid
                  ? `Valid voucher — ${STATUS[r.status].en}`
                  : r.status === "cancelled" || r.current_status === "cancelled"
                    ? "This voucher has been cancelled"
                    : `Superseded — revision ${r.current_version} is the valid one`}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-5 text-sm">
              <Item
                k="رقم الفاوتشر · No."
                v={`${r.number}${r.version > 1 ? ` · Rev. ${r.version}` : ""}`}
                ltr
              />
              <Item k="النوع · Type" v={KIND_TITLE[r.kind]?.ar ?? r.kind} />
              <Item k="الضيف · Guest" v={r.lead_guest || "—"} />
              <Item k="اتصدر · Issued" v={dateTimeText(r.issued_at, "ar")} />
              <Item k="الخدمة · Service" v={r.title || "—"} wide />
              <Item
                k="التاريخ · Dates"
                v={`${dateText(r.start, "ar")}${r.end && r.end !== r.start ? ` ← ${dateText(r.end, "ar")}` : ""}`}
                wide
              />
            </dl>
            {r.company?.phone && (
              <p className="border-t px-5 py-3 text-center text-xs text-[#5D6773]">
                للاستفسار · Enquiries: <bdi dir="ltr">{r.company.phone}</bdi>
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function Item({ k, v, wide, ltr }: { k: string; v: string; wide?: boolean; ltr?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <dt className="text-xs text-[#5D6773]">{k}</dt>
      <dd className="font-semibold" dir={ltr ? "ltr" : "auto"}>
        {v}
      </dd>
    </div>
  );
}
