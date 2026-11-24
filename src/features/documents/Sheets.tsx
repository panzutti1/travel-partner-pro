// The customer documents as A4 sheets (794 × 1123 px), in the company's name, logo and colour.
// They render the same on screen and in the PDF (captured from the DOM by pdf.ts).
import { readPlan } from "@/features/payments/api";
import { splitText } from "@/features/hotel-bookings/coverage";
import type { ReactNode } from "react";
import { formatMoney } from "@/features/operations/model";
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";
import { logoUrl, type Company } from "@/features/company/api";
import { TripVoucherSheet } from "./TripVoucher";
import { InvoicePaper, type PaperPayment } from "./InvoicePaper";
import {
  amountWords,
  DOC_TITLE,
  bookingHeadline,
  confirmedPayments,
  mergePayments,
  stayOf,
  serviceName,
  docLines,
  groupLines,
  groupRef,
  groupTotals,
  docTotals,
  mealText,
  paperHotelPhone,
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
          <div className="text-[12px] text-[#4A5850]">حجز تابع لـ</div>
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
            {paperHotelPhone(b) && (
              <div className="text-[13px] text-[#4A5850]">
                تليفون الفندق <Ltr>{paperHotelPhone(b)}</Ltr>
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
const quoteNote = "الأسعار حسب التوفر وقت التأكيد، والحجز يتأكد بعد سداد الدفعة.";

const paperCustomer = (b: BookingDetail): [string, ReactNode][] => [
  ["الاسم", b.customer.name],
  ["الكود", <Ltr key="c">{b.customer.code}</Ltr>],
  ...(b.customer.phone
    ? ([["التليفون", <Ltr key="p">{b.customer.phone}</Ltr>]] as [string, ReactNode][])
    : []),
];

// a payment spread over several services of the booking is one line (owner 2026-11-23)
const paperPayments = (list: readonly BookingDetail[]): PaperPayment[] =>
  mergePayments(list.flatMap((x) => confirmedPayments(x))).map((p) => ({
    ref: p.refs.join(" + "),
    date: shortDate(p.date),
    method: p.from_balance ? "من رصيد العميل" : (p.method ?? ""),
    amount: Number(p.amount),
    currency: p.currency,
  }));

export function InvoiceSheet({
  b,
  company,
  kind,
}: {
  b: BookingDetail;
  company: Company;
  kind: "quote" | "invoice";
}) {
  const cur = b.currency;
  const t = docTotals(b);
  const service = b.kind === "service" && b.service?.kind !== "hotel";
  const hotelName = b.kind === "service" ? serviceName(b.service) || b.hotel.name : b.hotel.name;
  const st = stayOf(b);
  const booking: [string, ReactNode][] = service
    ? [
        ["الخدمة", hotelName],
        ["التاريخ", shortDate(b.check_in)],
      ]
    : [
        ["الفندق", hotelName],
        ["الدخول / الخروج", `${shortDate(st.checkIn)} — ${shortDate(st.checkOut)}`],
        [
          "المدة",
          `${st.nights} ${st.nights === 1 ? "ليلة" : "ليالي"}${st.meal ? ` · ${mealText(st.meal)}` : ""}`,
        ],
      ];
  return (
    <InvoicePaper
      company={company}
      kind={kind}
      number={b.ref}
      date={shortDate(b.today)}
      refs={b.ref}
      customer={paperCustomer(b)}
      bookingTitle="الحجز"
      booking={booking}
      lines={docLines(b).map((l) => ({ ...l, currency: cur }))}
      totals={[{ currency: cur, ...t }]}
      payments={paperPayments([b])}
      banks={company.bank_details.filter((x) => !x.currency || x.currency === cur)}
      notes={[
        // owner 2026-11-24: the customer reads how the total splits, with the hotel's own name
        hotelPartNote(b, hotelName),
        company.invoice_notes || (kind === "quote" ? quoteNote : ""),
      ]
        .filter(Boolean)
        .join("\n")}
      warning={b.stage === "cancelled" ? "الحجز ده ملغى." : null}
    />
  );
}

/** «الإجمالي X، Y تُدفع لنا والباقي Z يُدفع لـ <الفندق> مباشرة» while that part is still planned. */
function hotelPartNote(b: BookingDetail, hotelName: string): string {
  const plan = readPlan(b.payment_plan);
  if (!plan || plan.hotel_recorded || !(plan.hotel_amount > 0)) return "";
  return splitText(Number(b.due), Math.min(plan.hotel_amount, Number(b.due)), hotelName, b.currency);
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
  const totals = groupTotals(list);
  const curs = new Set(totals.map((t) => t.currency));
  return (
    <InvoicePaper
      company={company}
      kind={kind}
      number={groupRef(list)}
      date={shortDate(b.today)}
      refs={list.map((x) => x.ref).join(" · ")}
      customer={paperCustomer(b)}
      bookingTitle="الحجز"
      booking={list.map((x) => {
        const st = stayOf(x);
        return [
          bookingHeadline(x),
          st.checkIn === st.checkOut
            ? shortDate(st.checkIn)
            : `${shortDate(st.checkIn)} — ${shortDate(st.checkOut)} · ${st.nights} ${st.nights === 1 ? "ليلة" : "ليالي"}`,
        ] as [string, ReactNode];
      })}
      lines={groupLines(list)}
      totals={totals}
      payments={paperPayments(list)}
      banks={company.bank_details.filter((x) => !x.currency || curs.has(x.currency))}
      notes={company.invoice_notes || (kind === "quote" ? quoteNote : "")}
      warning={null}
    />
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
