// The customer documents as A4 sheets (794 × 1123 px), in the company's name, logo and colour.
// They render the same on screen and in the PDF (captured from the DOM by pdf.ts).
import type { ReactNode } from "react";
import { formatMoney } from "@/features/operations/model";
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";
import { logoUrl, type Company } from "@/features/company/api";
import { TripVoucherSheet } from "./TripVoucher";
import {
  amountWords,
  DOC_TITLE,
  bookingHeadline,
  confirmedPayments,
  serviceName,
  docLines,
  groupLines,
  groupRef,
  groupTotals,
  docTotals,
  mealText,
  receiptTitle,
  receivers,
  roomKids,
  roomLabel,
  serviceDetails,
  voucherTitle,
  voucherWarning,
  type DocKind,
} from "./model";

const FONT = "'Readex Pro Variable', 'Noto Sans Arabic', Tahoma, sans-serif";

/** Dark text on light brand colours, white on dark ones. */
export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return "#ffffff";
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
  return l > 0.42 ? "#14201A" : "#ffffff";
}

export const longDate = (v: string | null | undefined) => {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("ar-EG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};
export const shortDate = (v: string | null | undefined) => {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
};

function Sheet({
  company,
  title,
  number,
  meta,
  warning,
  notes,
  children,
}: {
  company: Company;
  title: string;
  number: string;
  meta: [string, ReactNode][];
  warning?: string | null;
  notes?: string;
  children: ReactNode;
}) {
  const brand = company.brand_color || "#1F4A33";
  const ink = inkOn(brand);
  const logo = logoUrl(company.logo_path);
  const contacts = [
    company.phone && `تليفون ${company.phone}`,
    company.whatsapp && `واتساب ${company.whatsapp}`,
    company.email,
    company.website,
  ].filter(Boolean);
  const legal = [
    company.commercial_registration && `سجل تجاري ${company.commercial_registration}`,
    company.tax_id && `بطاقة ضريبية ${company.tax_id}`,
    company.tourism_license && `ترخيص سياحة ${company.tourism_license}`,
  ].filter(Boolean);
  return (
    <article
      dir="rtl"
      lang="ar"
      className="vx-paper relative flex flex-col overflow-hidden bg-white text-[#1B2420]"
      style={{ width: 794, minHeight: 1123, fontFamily: FONT, fontSize: 14, lineHeight: 1.55 }}
    >
      {warning && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
        >
          <span
            className="rotate-[-24deg] whitespace-nowrap font-bold"
            style={{ fontSize: 96, color: "rgba(185, 28, 28, 0.10)" }}
          >
            {warning}
          </span>
        </div>
      )}
      <header
        className="flex items-center justify-between gap-6 px-12 py-8"
        style={{ background: brand, color: ink }}
      >
        <div className="flex min-w-0 items-center gap-4">
          {logo ? (
            <img
              src={logo}
              alt=""
              crossOrigin="anonymous"
              className="h-16 w-16 shrink-0 rounded-xl bg-white object-contain p-1.5"
            />
          ) : (
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl text-2xl font-bold"
              style={{ background: ink, color: brand }}
            >
              {company.name.trim().charAt(0)}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate text-[22px] font-bold leading-tight">{company.name}</div>
            {(company.tagline || company.legal_name) && (
              <div className="truncate text-[13px] opacity-80">
                {company.tagline || company.legal_name}
              </div>
            )}
          </div>
        </div>
        <div className="shrink-0 text-start">
          <div className="text-[26px] font-bold leading-tight">{title}</div>
          <div className="mt-0.5 text-[15px] font-semibold opacity-90" dir="ltr">
            {number}
          </div>
        </div>
      </header>

      <div className="flex flex-wrap gap-x-8 gap-y-1 border-b border-[#E3E8E4] bg-[#F6F8F5] px-12 py-3 text-[13px]">
        {meta.map(([k, v]) => (
          <div key={k}>
            <span className="text-[#66746B]">{k}: </span>
            <b className="font-semibold">{v}</b>
          </div>
        ))}
      </div>

      {warning && (
        <div className="mx-12 mt-5 rounded-lg border border-[#F2C2BC] bg-[#FDF1EF] px-4 py-2 text-[13px] font-semibold text-[#9B2C20]">
          {warning === "ملغى"
            ? "الحجز ده ملغى."
            : "الحجز لسه ما اتأكدش من الفندق/المورد — المستند ده للعلم فقط."}
        </div>
      )}

      <main className="flex-1 space-y-5 px-12 py-6">{children}</main>

      {notes && (
        <section className="mx-12 mb-6 rounded-xl border border-[#E3E8E4] px-5 py-3">
          <div className="mb-1 text-[12px] font-semibold text-[#66746B]">ملاحظات</div>
          <p className="whitespace-pre-line text-[13px]">{notes}</p>
        </section>
      )}

      <footer className="px-12 pb-7 text-[12px] text-[#5C6A61]">
        <div className="mb-3 h-[3px] rounded-full" style={{ background: brand }} />
        {contacts.length > 0 && <div dir="auto">{contacts.join("  ·  ")}</div>}
        {company.address && <div>{company.address}</div>}
        {legal.length > 0 && <div>{legal.join("  ·  ")}</div>}
        {company.name !== "Valley X" && (
          <div className="mt-2 text-[10px] text-[#9AA59E]" dir="ltr">
            Powered by Valley X
          </div>
        )}
      </footer>
    </article>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#E3E8E4]">
      <div className="border-b border-[#E3E8E4] bg-[#F6F8F5] px-4 py-2 text-[12px] font-semibold text-[#4A5850]">
        {title}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-[#66746B]">{k}</dt>
          <dd className="font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const Ltr = ({ children }: { children: ReactNode }) => (
  <span dir="ltr" className="inline-block">
    {children}
  </span>
);

const customerRows = (b: BookingDetail): [string, ReactNode][] => [
  ["الاسم", b.customer.name],
  ["الكود", <Ltr key="c">{b.customer.code}</Ltr>],
  ...(b.customer.phone
    ? ([["التليفون", <Ltr key="p">{b.customer.phone}</Ltr>]] as [string, ReactNode][])
    : []),
];

// ------------------------------------------------------------------ voucher
export function VoucherSheet({ b, company }: { b: BookingDetail; company: Company }) {
  const brand = company.brand_color || "#1F4A33";
  const service = b.kind === "service";
  const names = receivers(b);
  const hasKids = b.rooms.some((r) => (r.child_ages ?? []).some((a) => a.length > 0));
  return (
    <Sheet
      company={company}
      title={voucherTitle(b)}
      number={b.ref}
      warning={voucherWarning(b)}
      notes={company.voucher_notes}
      meta={[
        ["رقم الحجز", <Ltr key="r">{b.ref}</Ltr>],
        ["تاريخ الإصدار", shortDate(b.today)],
      ]}
    >
      <div className="grid grid-cols-2 gap-4">
        <div
          className="rounded-xl px-5 py-4"
          style={{ background: `${brand}14`, border: `1.5px solid ${brand}55` }}
        >
          <div className="text-[12px] text-[#4A5850]">
            {service ? "رقم تأكيد المورد" : "رقم تأكيد الفندق"}
          </div>
          <div className="mt-1 text-[26px] font-bold" dir="ltr" style={{ color: brand }}>
            {b.hotel_confirmation_no || "—"}
          </div>
        </div>
        <div className="rounded-xl border border-[#E3E8E4] px-5 py-4">
          <div className="text-[12px] text-[#4A5850]">العميل</div>
          <div className="mt-1 text-[18px] font-bold">{b.customer.name}</div>
          {b.customer.phone && (
            <div className="text-[13px] text-[#4A5850]" dir="ltr">
              {b.customer.phone}
            </div>
          )}
        </div>
      </div>

      {service && b.service ? (
        <Box title={voucherTitle(b).replace("فاوتشر ", "")}>
          <KV
            rows={[
              ["الخدمة", b.service.title],
              ["التاريخ", longDate(b.service.date)],
              ["عدد الأفراد", String(b.service.persons || names.length || 1)],
              ...serviceDetails(b),
            ]}
          />
        </Box>
      ) : (
        <Box title="الفندق والإقامة">
          <div className="mb-3">
            <div className="text-[20px] font-bold">{b.hotel.name}</div>
            {b.hotel.address && <div className="text-[13px] text-[#4A5850]">{b.hotel.address}</div>}
            {b.hotel.phone && (
              <div className="text-[13px] text-[#4A5850]">
                تليفون الفندق <Ltr>{b.hotel.phone}</Ltr>
              </div>
            )}
          </div>
          <div className="grid grid-cols-4 gap-3 text-center">
            {(
              [
                ["الدخول", longDate(b.check_in)],
                ["الخروج", longDate(b.check_out)],
                ["الليالي", String(b.nights)],
                ["الوجبات", mealText(b.meal_plan)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-lg bg-[#F6F8F5] px-2 py-2.5">
                <div className="text-[11px] text-[#66746B]">{k}</div>
                <div className="text-[13.5px] font-semibold">{v}</div>
              </div>
            ))}
          </div>
        </Box>
      )}

      {service ? (
        names.length > 0 && (
          <Box title={`المسافرين (${names.length})`}>
            <ol className="grid grid-cols-2 gap-x-6 gap-y-1">
              {names.map((n, i) => (
                <li key={i}>
                  <span className="text-[#66746B]">{i + 1}. </span>
                  {n}
                </li>
              ))}
            </ol>
          </Box>
        )
      ) : (
        <Box title="الغرف والمستلمين">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="text-[12px] text-[#66746B]">
                <th className="pb-2 text-start font-medium">نوع الغرفة</th>
                <th className="pb-2 text-start font-medium">العدد</th>
                <th className="pb-2 text-start font-medium">المستلمين</th>
                {hasKids && <th className="pb-2 text-start font-medium">الأطفال</th>}
              </tr>
            </thead>
            <tbody>
              {b.rooms.map((r) => {
                const list = (r.guest_names ?? []).filter((n) => n?.trim());
                return (
                  <tr key={r.room_type_id} className="border-t border-[#EEF1EE] align-top">
                    <td className="py-2 font-semibold">{roomLabel(r)}</td>
                    <td className="py-2">{r.qty}</td>
                    <td className="py-2">
                      {list.length ? list.join("، ") : <span className="text-[#9AA59E]">—</span>}
                    </td>
                    {hasKids && (
                      <td className="py-2">
                        {roomKids(r.child_ages).map((x) => (
                          <div key={x}>{x}</div>
                        ))}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
      )}
      <p className="text-[12.5px] text-[#4A5850]">
        يرجى تقديم الفاوتشر ده وإثبات الشخصية عند الوصول.
      </p>
    </Sheet>
  );
}

// ------------------------------------------------------------------ quote / invoice
export function InvoiceSheet({
  b,
  company,
  kind,
}: {
  b: BookingDetail;
  company: Company;
  kind: "quote" | "invoice";
}) {
  const brand = company.brand_color || "#1F4A33";
  const lines = docLines(b);
  const t = docTotals(b);
  const cur = b.currency;
  const banks = company.bank_details.filter((x) => !x.currency || x.currency === cur);
  const notes =
    company.invoice_notes ||
    (kind === "quote" ? "الأسعار حسب التوفر وقت التأكيد، والحجز يتأكد بعد سداد الدفعة." : "");
  return (
    <Sheet
      company={company}
      title={DOC_TITLE[kind]}
      number={b.ref}
      warning={b.stage === "cancelled" ? "ملغى" : null}
      notes={notes}
      meta={[
        ["رقم الحجز", <Ltr key="r">{b.ref}</Ltr>],
        ["تاريخ الإصدار", shortDate(b.today)],
        ["العملة", cur],
      ]}
    >
      <div className="grid grid-cols-2 gap-4">
        <Box title="العميل">
          <KV rows={customerRows(b)} />
        </Box>
        <Box title={b.kind === "service" ? "الخدمة" : "الإقامة"}>
          <KV
            rows={
              b.kind === "service"
                ? [
                    [
                      b.service?.kind === "hotel" ? "الفندق" : "الخدمة",
                      serviceName(b.service) || b.hotel.name,
                    ],
                    ["التاريخ", shortDate(b.check_in)],
                  ]
                : [
                    ["الفندق", b.hotel.name],
                    ["الدخول", shortDate(b.check_in)],
                    ["الخروج", shortDate(b.check_out)],
                  ]
            }
          />
        </Box>
      </div>

      <table className="w-full overflow-hidden rounded-xl text-[13.5px]">
        <thead>
          <tr style={{ background: brand, color: inkOn(brand) }} className="text-[12.5px]">
            <th className="px-3 py-2.5 text-start font-semibold">البيان</th>
            <th className="w-[70px] px-3 py-2.5 text-start font-semibold">العدد</th>
            <th className="w-[150px] px-3 py-2.5 text-start font-semibold">السعر</th>
            <th className="w-[160px] px-3 py-2.5 text-start font-semibold">الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-b border-[#EEF1EE] align-top">
              <td className="px-3 py-2.5">
                <div className="font-semibold">{l.description}</div>
                {l.detail && <div className="text-[12px] text-[#66746B]">{l.detail}</div>}
              </td>
              <td className="px-3 py-2.5">{l.qty}</td>
              <td className="px-3 py-2.5" dir="ltr">
                {formatMoney(l.unit, cur)}
              </td>
              <td className="px-3 py-2.5 font-semibold" dir="ltr">
                {formatMoney(l.total, cur)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-start justify-between gap-6">
        <div className="flex-1 text-[12.5px] text-[#4A5850]">
          <div className="font-semibold text-[#1B2420]">
            {amountWords(kind === "invoice" && t.paid > 0 ? t.remaining : t.total, cur)}
          </div>
          <div>{kind === "invoice" && t.paid > 0 ? "(المبلغ المتبقي)" : "(إجمالي الحجز)"}</div>
        </div>
        <dl className="w-[300px] space-y-1.5 text-[14px]">
          <div className="flex justify-between">
            <dt className="text-[#66746B]">الإجمالي</dt>
            <dd dir="ltr" className="font-semibold">
              {formatMoney(t.total, cur)}
            </dd>
          </div>
          {kind === "invoice" && (
            <div className="flex justify-between">
              <dt className="text-[#66746B]">المدفوع</dt>
              <dd dir="ltr">{formatMoney(t.paid, cur)}</dd>
            </div>
          )}
          <div
            className="flex justify-between rounded-lg px-3 py-2 text-[16px] font-bold"
            style={{ background: `${brand}14`, color: brand }}
          >
            <dt>{kind === "invoice" ? (t.remaining > 0 ? "المتبقي" : "تم السداد") : "المطلوب"}</dt>
            <dd dir="ltr">
              {formatMoney(kind === "invoice" ? Math.max(t.remaining, 0) : t.total, cur)}
            </dd>
          </div>
        </dl>
      </div>

      {kind === "invoice" && confirmedPayments(b).length > 0 && (
        <Box title="المدفوعات">
          <table className="w-full text-[13px]">
            <tbody>
              {confirmedPayments(b).map((p) => (
                <tr key={p.ref + p.created_at} className="border-b border-[#EEF1EE] last:border-0">
                  <td className="px-2 py-1.5">
                    <span dir="ltr">{p.ref}</span>
                  </td>
                  <td className="px-2 py-1.5">{shortDate(p.date)}</td>
                  <td className="px-2 py-1.5">{p.from_balance ? "من رصيد العميل" : p.method}</td>
                  <td className="px-2 py-1.5 font-semibold" dir="ltr">
                    {formatMoney(p.amount, p.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      )}

      {banks.length > 0 && (kind === "quote" || t.remaining > 0) && (
        <Box title="للتحويل البنكي">
          <div className="grid grid-cols-2 gap-3">
            {banks.map((x, i) => (
              <div key={i} className="rounded-lg bg-[#F6F8F5] px-3 py-2 text-[13px]">
                <div className="font-semibold">
                  {[x.bank, x.currency].filter(Boolean).join(" · ")}
                </div>
                {x.holder && <div>باسم {x.holder}</div>}
                {x.number && (
                  <div>
                    رقم الحساب <Ltr>{x.number}</Ltr>
                  </div>
                )}
                {x.iban && (
                  <div>
                    IBAN <Ltr>{x.iban}</Ltr>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Box>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ quote / invoice of the whole booking
export function GroupInvoiceSheet({
  list,
  company,
  kind,
}: {
  list: readonly BookingDetail[];
  company: Company;
  kind: "quote" | "invoice";
}) {
  const b = list[0]!;
  const brand = company.brand_color || "#1F4A33";
  const lines = groupLines(list);
  const totals = groupTotals(list);
  const payments = list.flatMap((x) => confirmedPayments(x));
  const curs = new Set(totals.map((t) => t.currency));
  const banks = company.bank_details.filter((x) => !x.currency || curs.has(x.currency));
  const notes =
    company.invoice_notes ||
    (kind === "quote" ? "الأسعار حسب التوفر وقت التأكيد، والحجز يتأكد بعد سداد الدفعة." : "");
  const owed = totals.some((t) => t.remaining > 0);
  return (
    <Sheet
      company={company}
      title={DOC_TITLE[kind]}
      number={groupRef(list)}
      warning={null}
      notes={notes}
      meta={[
        ["أرقام الحجز", <Ltr key="r">{list.map((x) => x.ref).join(" · ")}</Ltr>],
        ["تاريخ الإصدار", shortDate(b.today)],
        ["العملة", [...curs].join(" + ")],
      ]}
    >
      <div className="grid grid-cols-2 gap-4">
        <Box title="العميل">
          <KV rows={customerRows(b)} />
        </Box>
        <Box title="الحجز">
          <ul className="space-y-1 text-[13px]">
            {list.map((x) => (
              <li key={x.reservation_id} className="flex justify-between gap-2">
                <span className="font-semibold">{bookingHeadline(x)}</span>
                <span className="text-[#66746B]">
                  {x.kind === "service" || x.check_in === x.check_out
                    ? shortDate(x.check_in)
                    : `${shortDate(x.check_in)} ← ${shortDate(x.check_out)}`}
                </span>
              </li>
            ))}
          </ul>
        </Box>
      </div>

      <table className="w-full overflow-hidden rounded-xl text-[13.5px]">
        <thead>
          <tr style={{ background: brand, color: inkOn(brand) }} className="text-[12.5px]">
            <th className="px-3 py-2.5 text-start font-semibold">البيان</th>
            <th className="w-[70px] px-3 py-2.5 text-start font-semibold">العدد</th>
            <th className="w-[150px] px-3 py-2.5 text-start font-semibold">السعر</th>
            <th className="w-[160px] px-3 py-2.5 text-start font-semibold">الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-b border-[#EEF1EE] align-top">
              <td className="px-3 py-2.5">
                <div className="font-semibold">{l.description}</div>
                {l.detail && <div className="text-[12px] text-[#66746B]">{l.detail}</div>}
              </td>
              <td className="px-3 py-2.5">{l.qty}</td>
              <td className="px-3 py-2.5" dir="ltr">
                {formatMoney(l.unit, l.currency)}
              </td>
              <td className="px-3 py-2.5 font-semibold" dir="ltr">
                {formatMoney(l.total, l.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {totals.map((t) => (
        <div key={t.currency} className="flex items-start justify-between gap-6">
          <div className="flex-1 text-[12.5px] text-[#4A5850]">
            <div className="font-semibold text-[#1B2420]">
              {amountWords(kind === "invoice" && t.paid > 0 ? t.remaining : t.total, t.currency)}
            </div>
            <div>{kind === "invoice" && t.paid > 0 ? "(المبلغ المتبقي)" : "(إجمالي الحجز)"}</div>
          </div>
          <dl className="w-[300px] space-y-1.5 text-[14px]">
            <div className="flex justify-between">
              <dt className="text-[#66746B]">الإجمالي</dt>
              <dd dir="ltr" className="font-semibold">
                {formatMoney(t.total, t.currency)}
              </dd>
            </div>
            {kind === "invoice" && (
              <div className="flex justify-between">
                <dt className="text-[#66746B]">المدفوع</dt>
                <dd dir="ltr">{formatMoney(t.paid, t.currency)}</dd>
              </div>
            )}
            <div
              className="flex justify-between rounded-lg px-3 py-2 text-[16px] font-bold"
              style={{ background: `${brand}14`, color: brand }}
            >
              <dt>
                {kind === "invoice" ? (t.remaining > 0 ? "المتبقي" : "تم السداد") : "المطلوب"}
              </dt>
              <dd dir="ltr">
                {formatMoney(kind === "invoice" ? Math.max(t.remaining, 0) : t.total, t.currency)}
              </dd>
            </div>
          </dl>
        </div>
      ))}

      {kind === "invoice" && payments.length > 0 && (
        <Box title="المدفوعات">
          <table className="w-full text-[13px]">
            <tbody>
              {payments.map((p) => (
                <tr key={p.ref + p.created_at} className="border-b border-[#EEF1EE] last:border-0">
                  <td className="px-2 py-1.5">
                    <span dir="ltr">{p.ref}</span>
                  </td>
                  <td className="px-2 py-1.5">{shortDate(p.date)}</td>
                  <td className="px-2 py-1.5">{p.from_balance ? "من رصيد العميل" : p.method}</td>
                  <td className="px-2 py-1.5 font-semibold" dir="ltr">
                    {formatMoney(p.amount, p.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      )}

      {banks.length > 0 && (kind === "quote" || owed) && (
        <Box title="للتحويل البنكي">
          <div className="grid grid-cols-2 gap-3">
            {banks.map((x, i) => (
              <div key={i} className="rounded-lg bg-[#F6F8F5] px-3 py-2 text-[13px]">
                <div className="font-semibold">
                  {[x.bank, x.currency].filter(Boolean).join(" · ")}
                </div>
                {x.holder && <div>باسم {x.holder}</div>}
                {x.number && (
                  <div>
                    رقم الحساب <Ltr>{x.number}</Ltr>
                  </div>
                )}
                {x.iban && (
                  <div>
                    IBAN <Ltr>{x.iban}</Ltr>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Box>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ receipt
export function ReceiptSheet({
  b,
  p,
  company,
}: {
  b: BookingDetail;
  p: DetailPayment;
  company: Company;
}) {
  const brand = company.brand_color || "#1F4A33";
  const what =
    b.kind === "service"
      ? `${serviceName(b.service) || b.hotel.name} بتاريخ ${shortDate(b.check_in)}`
      : `الإقامة في ${b.hotel.name} من ${shortDate(b.check_in)} إلى ${shortDate(b.check_out)}`;
  const pending = p.check === "pending";
  return (
    <Sheet
      company={company}
      title={receiptTitle(p)}
      number={p.ref}
      notes={company.receipt_notes}
      meta={[
        ["رقم الإيصال", <Ltr key="r">{p.ref}</Ltr>],
        ["التاريخ", shortDate(p.date)],
        ["رقم الحجز", <Ltr key="b">{b.ref}</Ltr>],
      ]}
    >
      <div
        className="rounded-2xl px-6 py-6 text-center"
        style={{ background: `${brand}10`, border: `1.5px solid ${brand}44` }}
      >
        <div className="text-[13px] text-[#4A5850]">المبلغ</div>
        <div className="mt-1 text-[36px] font-bold" dir="ltr" style={{ color: brand }}>
          {formatMoney(p.amount, p.currency)}
        </div>
        <div className="mt-1 text-[14px] font-semibold">
          {amountWords(Number(p.amount), p.currency)}
        </div>
      </div>

      <p className="text-[16px] leading-loose">
        {p.from_balance ? "تم خصم" : "استلمنا من"} <b>{b.customer.name}</b>
        {p.from_balance ? " من رصيده لدينا" : ""} مبلغ وقدره{" "}
        <b dir="ltr">{formatMoney(p.amount, p.currency)}</b>، وذلك عن حجز رقم{" "}
        <b dir="ltr">{b.ref}</b> — {what}.
      </p>

      <Box title="تفاصيل الدفع">
        <KV
          rows={[
            ["طريقة الدفع", p.from_balance ? "خصم من رصيد العميل" : p.method || "—"],
            ...(p.account && !p.from_balance
              ? ([["إلى", p.account]] as [string, ReactNode][])
              : []),
            ...(p.transfer_ref
              ? ([["رقم التحويل", <Ltr key="t">{p.transfer_ref}</Ltr>]] as [string, ReactNode][])
              : []),
            ...(p.receiver ? ([["المسلِّم", p.receiver]] as [string, ReactNode][]) : []),
            ["استلمه", p.by ?? "—"],
            ["إجمالي الحجز", <Ltr key="d">{formatMoney(b.due, b.currency)}</Ltr>],
            [
              "المتبقي بعد كل المدفوعات",
              <Ltr key="o">{formatMoney(Math.max(b.outstanding, 0), b.currency)}</Ltr>,
            ],
          ]}
        />
      </Box>
      {pending && (
        <p className="rounded-lg bg-[#FFF7E6] px-4 py-2 text-[13px] text-[#7A5310]">
          التحويل ده تحت مراجعة الحسابات، والإيصال يعتبر نهائي بعد تأكيد وصول المبلغ.
        </p>
      )}

      <div className="grid grid-cols-2 gap-10 pt-10 text-center text-[13px] text-[#4A5850]">
        <div>
          <div className="mx-auto mb-2 h-px w-48 bg-[#B9C3BC]" />
          توقيع المستلم
        </div>
        <div>
          <div className="mx-auto mb-2 h-px w-48 bg-[#B9C3BC]" />
          ختم الشركة
        </div>
      </div>
    </Sheet>
  );
}

export function DocSheet({
  kind,
  b,
  company,
  payment,
}: {
  kind: DocKind;
  b: BookingDetail;
  company: Company;
  payment?: DetailPayment | undefined;
}) {
  if (kind === "voucher") return <TripVoucherSheet list={[b]} company={company} />;
  if (kind === "receipt" && payment) return <ReceiptSheet b={b} p={payment} company={company} />;
  return <InvoiceSheet b={b} company={company} kind={kind === "quote" ? "quote" : "invoice"} />;
}
