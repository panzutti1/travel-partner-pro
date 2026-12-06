// «الفاوتشرات»: every issued voucher (current versions), searchable by number, guest, hotel or
// booking ref, by status and issue date; a row opens the voucher with its history and delivery.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ErrorBox } from "@/components/app/ui";
import { voucherSearchQuery } from "./api";
import {
  KIND_SHORT,
  STATUS,
  dateText,
  dateTimeText,
  voucherNumber,
  type VoucherStatus,
} from "./model";
import { VoucherDialog } from "./VoucherDialog";

const FILTERS: { key: "" | VoucherStatus; label: string }[] = [
  { key: "", label: "الكل" },
  { key: "confirmed", label: "مؤكد" },
  { key: "amended", label: "معدّل" },
  { key: "pending", label: "تحت التأكيد" },
  { key: "cancelled", label: "ملغي" },
];

export function VouchersPage() {
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [status, setStatus] = useState<"" | VoucherStatus>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<{ reservation: string; whole: boolean } | null>(null);
  const list = useQuery(voucherSearchQuery(q, status, from, to));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4">
        <form
          className="relative min-w-[240px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(typed.trim());
          }}
        >
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="ps-9"
            placeholder="رقم الفاوتشر، اسم الضيف، الفندق، رقم الحجز… ثم Enter"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => setQ(typed.trim())}
          />
        </form>
        <label className="text-xs text-muted-foreground">
          اتصدر من
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-xs text-muted-foreground">
          لحد
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatus(f.key)}
              className={`rounded-full border px-3 py-1 text-sm ${status === f.key ? "border-primary bg-primary-solid text-primary-foreground" : ""}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> بنحمّل…
        </p>
      ) : list.data.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          مفيش فاوتشرات بالبحث ده. الفاوتشر بيطلع لوحده أول ما المورد يأكد الحجز، أو من «الفاوتشر»
          في صفحة الحجز.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start">الفاوتشر</th>
                <th className="px-3 py-2 text-start">الضيف</th>
                <th className="hidden px-3 py-2 text-start md:table-cell">الخدمة</th>
                <th className="hidden px-3 py-2 text-start sm:table-cell">التاريخ</th>
                <th className="px-3 py-2 text-start">الحالة</th>
                <th className="hidden px-3 py-2 text-start lg:table-cell">اتصدر</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((v) => {
                const st = STATUS[v.status];
                const anchor = v.reservation_id ?? v.anchor_id ?? null;
                return (
                  <tr
                    key={v.id}
                    className="cursor-pointer border-t hover:bg-muted/40"
                    onClick={() => anchor && setOpen({ reservation: anchor, whole: !!v.group_id })}
                  >
                    <td className="px-3 py-2">
                      <div className="font-semibold" dir="ltr">
                        {voucherNumber(v, "ar")}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {KIND_SHORT[v.kind]} · {v.lang === "en" ? "EN" : "ع"} ·{" "}
                        <bdi dir="ltr">{v.ref}</bdi>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <bdi>{v.lead_guest || "—"}</bdi>
                    </td>
                    <td className="hidden max-w-[260px] truncate px-3 py-2 md:table-cell">
                      {v.title || "—"}
                    </td>
                    <td className="hidden px-3 py-2 text-xs sm:table-cell">
                      {dateText(v.start, "ar", false)}
                      {v.end && v.end !== v.start ? ` ← ${dateText(v.end, "ar", false)}` : ""}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className="rounded-md border px-2 py-0.5 text-xs font-bold"
                        style={{ borderColor: st.tone, color: st.tone }}
                      >
                        {st.ar}
                      </span>
                      {v.outdated && (
                        <AlertTriangle
                          className="ms-1 inline size-4 text-amber-600"
                          aria-label="محتاج نسخة جديدة"
                        />
                      )}
                    </td>
                    <td className="hidden px-3 py-2 text-xs text-muted-foreground lg:table-cell">
                      {dateTimeText(v.issued_at, "ar")}
                      <div>{v.auto ? "تلقائي" : v.issued_by}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <VoucherDialog
          reservationId={open.reservation}
          whole={open.whole}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
