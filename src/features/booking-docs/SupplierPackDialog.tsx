// «ابعت الملف للمورد»: the request sheet (what to book, for whom, which papers are attached) plus
// every uploaded paper in one PDF, sent on WhatsApp to the hotel / supplier.
import { useState } from "react";
import { toast } from "sonner";
import { Download, Link2, LoaderCircle, MessageCircle, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EmailButton } from "@/features/email/EmailComposer";
import { bookingContext } from "@/features/email/context";
import { useCompany, logoUrl } from "@/features/company/api";
import { useAuth } from "@/lib/auth";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { mealText, serviceDetails } from "@/features/documents/model";
import { shortDate } from "@/features/documents/Sheets";
import { downloadBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import { useQuery } from "@tanstack/react-query";
import { linkQuery, linkUrl, type BookingDocs, type DocFile } from "./api";
import { buildPack, packFileName } from "./pack";

const SHEET_W = 794;

export function supplierOf(b: BookingDetail) {
  return b.kind === "service"
    ? {
        name: b.service?.supplier?.name ?? "المورد",
        phone: b.service?.supplier?.phone ?? b.hotel.phone,
      }
    : { name: b.hotel.name, phone: b.hotel.phone };
}

/** Papers in the order they go in the file: traveller by traveller, then the booking's own. */
export function packFiles(docs: BookingDocs): DocFile[] {
  return docs.files
    .filter((f) => f.doc_kind === "requirement" || f.doc_kind === "other")
    .sort((a, b) => (a.guest_no || 999) - (b.guest_no || 999) || a.label.localeCompare(b.label));
}

function RequestSheet({
  b,
  files,
  link,
}: {
  b: BookingDetail;
  files: DocFile[];
  link?: string | undefined;
}) {
  const company = useCompany();
  const { profile } = useAuth();
  const brand = company.brand_color || "#1F4A33";
  const sup = supplierOf(b);
  const logo = logoUrl(company.logo_path);
  const people =
    b.kind === "service"
      ? (b.service?.guest_names ?? []).filter(Boolean)
      : b.rooms.flatMap((r) =>
          (r.guest_names ?? []).filter(Boolean).map((n) => `${n} — ${r.name}`),
        );
  const rows: [string, string][] =
    b.kind === "service"
      ? [
          ["الخدمة", b.service?.title ?? ""],
          ["التاريخ", shortDate(b.check_in)],
          ...serviceDetails(b),
        ]
      : [
          ["الفندق", b.hotel.name],
          ["الدخول", shortDate(b.check_in)],
          ["الخروج", shortDate(b.check_out)],
          ["الإقامة", `${b.nights} ليالي · ${mealText(b.meal_plan)}`],
          ["الغرف", b.rooms.map((r) => `${r.qty} ${r.name}`).join(" + ")],
        ];
  return (
    <div
      dir="rtl"
      className="vx-paper bg-white text-[#1B2420]"
      style={{ width: SHEET_W, minHeight: 1123, fontFamily: "inherit" }}
    >
      <div
        className="flex items-center justify-between px-10 py-7"
        style={{ background: brand, color: "#fff" }}
      >
        <div className="flex items-center gap-4">
          {logo && (
            <img
              src={logo}
              alt=""
              className="size-14 rounded-xl bg-white object-contain p-1"
              crossOrigin="anonymous"
            />
          )}
          <div>
            <div className="text-2xl font-bold">{company.name}</div>
            <div className="text-sm opacity-80" dir="ltr">
              {[company.phone, company.email].filter(Boolean).join(" · ")}
            </div>
          </div>
        </div>
        <div className="text-end">
          <div className="text-3xl font-extrabold">طلب حجز</div>
          <div className="text-sm opacity-80" dir="ltr">
            {b.ref} · {shortDate(b.today)}
          </div>
        </div>
      </div>
      <div className="space-y-6 px-10 py-8 text-[15px]">
        <div className="rounded-xl border-2 p-4" style={{ borderColor: `${brand}40` }}>
          <div className="text-sm text-[#66746B]">إلى</div>
          <div className="text-xl font-bold">{sup.name}</div>
          <div className="mt-1 text-sm">
            برجاء تنفيذ الحجز التالي وإرسال{" "}
            {b.kind === "service" && b.service?.kind === "visa"
              ? "التأشيرة"
              : b.kind === "service" && b.service?.kind === "flight"
                ? "التذاكر"
                : "التأكيد"}{" "}
            على نفس الرقم{link ? " أو رفعه على اللينك تحت" : ""}.
          </div>
        </div>
        <table className="w-full text-[14px]">
          <tbody>
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <tr key={k} className="border-b border-[#EEF1EE]">
                  <td className="w-40 py-2 text-[#66746B]">{k}</td>
                  <td className="py-2 font-semibold">{v}</td>
                </tr>
              ))}
          </tbody>
        </table>
        {people.length > 0 && (
          <div>
            <div className="mb-2 font-bold" style={{ color: brand }}>
              الأسماء ({people.length})
            </div>
            <ol className="grid grid-cols-2 gap-x-6 gap-y-1.5">
              {people.map((n, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-[#66746B] tabular-nums">{i + 1}.</span>
                  <span className="font-semibold" dir="auto">
                    {n}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {files.length > 0 && (
          <div>
            <div className="mb-2 font-bold" style={{ color: brand }}>
              المرفقات ({files.length}) — في الصفحات التالية بنفس الترتيب
            </div>
            <ol className="space-y-1">
              {files.map((f, i) => (
                <li key={f.id} className="flex gap-2">
                  <span className="text-[#66746B] tabular-nums">{i + 1}.</span>
                  <span>
                    {f.label}
                    {f.guest_name && (
                      <>
                        {" — "}
                        <bdi className="font-bold">{f.guest_name}</bdi>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {link && (
          <div className="rounded-xl p-4" style={{ background: `${brand}10` }}>
            <div className="font-bold">لينك الحجز للمورد</div>
            <div className="text-sm">
              اضغط عليه لمشاهدة الطلب ورفع التأكيد مباشرة — من غير تسجيل.
            </div>
            <div
              dir="ltr"
              className="mt-1 break-all text-sm font-semibold"
              style={{ color: brand }}
            >
              {link}
            </div>
          </div>
        )}
        <div className="border-t pt-4 text-sm text-[#66746B]">
          للتواصل:{" "}
          {profile?.full_name && (
            <>
              <bdi>{profile.full_name}</bdi>
              {" — "}
            </>
          )}
          <span dir="ltr">{company.whatsapp || company.phone}</span>
        </div>
      </div>
    </div>
  );
}

export function SupplierPackDialog({
  b,
  docs,
  email,
  onClose,
}: {
  b: BookingDetail;
  docs: BookingDocs;
  /** opened from «الإيميلات»: which supplier email (request / amendment) and open it at once */
  email?:
    | {
        kind?: "supplier_request" | "supplier_amendment" | undefined;
        draftId?: string | null | undefined;
        auto?: boolean | undefined;
      }
    | undefined;
  onClose: () => void;
}) {
  // the supplier's own link (no login) to see the request and upload the answer
  const token = useQuery(linkQuery(b.reservation_id));
  const link = token.data ? linkUrl(token.data) : undefined;
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState<"" | "wa" | "pdf">("");
  const company = useCompany();
  const files = packFiles(docs);
  const sup = supplierOf(b);
  const fileName = packFileName(b.ref, b.customer.name);
  const missing = docs.need - docs.have;
  const message = [
    `السلام عليكم ${sup.name}،`,
    `مرفق طلب حجز ${b.ref}${files.length ? ` ومعاه ${files.length} مستند` : ""}.`,
    link ? `تقدروا تشوفوا الطلب وترفعوا التأكيد على اللينك ده: ${link}` : "",
    `— ${company.name}`,
  ]
    .filter(Boolean)
    .join("\n");

  async function run(kind: "wa" | "pdf") {
    if (!sheet || token.isLoading) return;
    setBusy(kind);
    try {
      const { blob, skipped } = await buildPack(sheet, files);
      if (skipped.length) toast.warning(`ملفات متضافتش (صيغة مش مدعومة): ${skipped.join("، ")}`);
      if (kind === "pdf") downloadBlob(blob, fileName);
      else {
        const r = await shareOnWhatsApp(blob, fileName, message, sup.phone);
        if (r === "downloaded")
          toast.success("الملف اتنزل — اسحبه في محادثة المورد اللي اتفتحت على واتساب", {
            duration: 7000,
          });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[min(96vw,880px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Send className="size-5 text-primary" /> ملف الطلب للمورد
            </DialogTitle>
            <DialogDescription className="text-xs">
              {sup.name}
              {sup.phone ? (
                <>
                  {" · "}
                  <span dir="ltr">{sup.phone}</span>
                </>
              ) : (
                " · مفيش رقم للمورد"
              )}
              {" · "}
              <Paperclip className="inline size-3" /> {files.length} مستند
            </DialogDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {link && (
              <Button
                variant="ghost"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(link)
                    .then(() => toast.success("اتنسخ لينك المورد"))
                    .catch(() => undefined)
                }
              >
                <Link2 className="size-4" /> انسخ لينك المورد
              </Button>
            )}
            <Button
              onClick={() => void run("wa")}
              disabled={!!busy}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
            >
              {busy === "wa" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              ابعت واتساب
            </Button>
            <EmailButton
              auto={!!email?.auto && !token.isLoading}
              disabled={!!busy || !sheet || token.isLoading}
              req={{
                kind:
                  email?.kind ??
                  (b.stage === "hotel_confirmation" && b.hotel_confirmed_at ? "supplier_amendment" : "supplier_request"),
                reservationId: b.reservation_id,
                draftId: email?.draftId ?? null,
                context: (lang) => ({ ...bookingContext(b)(lang), dueDate: undefined, link }),
                attachment: {
                  name: fileName,
                  make: async () => {
                    if (!sheet) throw new Error("الملف لسه بيتحمل");
                    const { blob, skipped } = await buildPack(sheet, files);
                    if (skipped.length) toast.warning(`ملفات متضافتش: ${skipped.join("، ")}`);
                    return blob;
                  },
                },
              }}
            />
            <Button variant="outline" onClick={() => void run("pdf")} disabled={!!busy}>
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              تنزيل PDF
            </Button>
          </div>
        </div>
        {missing > 0 && (
          <p className="border-b bg-warn/10 px-5 py-2 text-sm">
            لسه ناقص {missing} مستند إجباري — تقدر تبعت دلوقتي وتكمّل بعدين.
          </p>
        )}
        <div className="min-w-0 flex-1 overflow-auto bg-muted/60 p-3 sm:p-5">
          <div
            className="mx-auto w-fit origin-top shadow-lg ring-1 ring-black/5 max-sm:scale-[0.45]"
            dir="ltr"
          >
            <div ref={setSheet}>
              <RequestSheet b={b} files={files} link={link} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
