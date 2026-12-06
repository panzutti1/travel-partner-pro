// «العروض والباقات» — priced offers («داخلي» services). Added from «إضافة خدمة»; this list stays for
// viewing and editing (it left the menu, owner 2026-11-16). The booking team sees prices, not costs.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import {
  OFFER_KINDS,
  OFFER_KIND_ORDER,
  offerCanEditQuery,
  offersQuery,
  type Offer,
  type OfferKind,
} from "@/features/new-booking/api";
import { OfferDialog } from "@/features/services/OfferForm";

export const Route = createFileRoute("/_authenticated/service-offers")({
  head: () => ({
    meta: [
      { title: "العروض والباقات — Valley X" },
      { name: "description", content: "عروض الطيران والتأشيرات والحج والعمرة والنقل بأسعارها." },
    ],
  }),
  component: ServiceOffersPage,
});

const dateAr = (d: string | null) =>
  d ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short" }).format(new Date(d)) : "";

function ServiceOffersPage() {
  const { allows } = useAuth();
  const canSee =
    allows("hotel_bookings.manage") || allows("rates.manage") || allows("sell_prices.manage");
  const canEdit = useQuery(offerCanEditQuery).data === true;
  const [kind, setKind] = useState<OfferKind | "">("");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<Offer | "new" | null>(null);
  const dq = useDebounced(q, 250);
  const offers = useQuery({ ...offersQuery({ kind, on: "", all, q: dq.trim() }), enabled: canSee });
  if (!canSee) return <NoAccess what="العروض والباقات" />;
  const showCost = (offers.data ?? []).some((o) => o.cost !== null);

  return (
    <>
      <PageHeader
        title="العروض والباقات"
        description="عروض جاهزة بسعرها: طيران، تأشيرات، حج، عمرة ونقل. فريق الحجز بيختارها من «حجز جديد» والسعر بينزل لوحده."
        actions={
          canEdit ? (
            <Button onClick={() => setEdit("new")}>
              <Plus className="size-4" /> عرض جديد
            </Button>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        {(["", ...OFFER_KIND_ORDER] as const).map((k) => (
          <button
            key={k || "all"}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors",
              kind === k
                ? "border-primary bg-primary-solid text-primary-foreground"
                : "hover:bg-muted",
            )}
          >
            {k ? OFFER_KINDS[k] : "الكل"}
          </button>
        ))}
        <label className="relative ms-auto block w-60">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث في العروض"
            className="h-9 pe-8"
          />
        </label>
        <label className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
            className="size-4"
          />
          الموقوفة كمان
        </label>
      </div>

      {offers.error ? (
        <ErrorBox error={offers.error} />
      ) : !offers.data ? (
        <Loading label="جارٍ تحميل العروض" />
      ) : offers.data.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش عروض{canEdit ? " — اضغط «عرض جديد»" : ""}.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">العرض</th>
                <th className="px-3 py-2 text-start font-medium">النوع</th>
                <th className="px-3 py-2 text-start font-medium">المورد</th>
                <th className="px-3 py-2 text-end font-medium">سعر البيع</th>
                <th className="px-3 py-2 text-end font-medium">الحد الأدنى</th>
                {showCost && <th className="px-3 py-2 text-end font-medium">التكلفة</th>}
                <th className="px-3 py-2 text-start font-medium">ساري</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {offers.data.map((o) => (
                <tr key={o.id} className={cn("border-t", !o.is_active && "opacity-50")}>
                  <td className="px-3 py-2">
                    <p className="font-medium">{o.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {Object.values(o.details).filter(Boolean).join(" · ")}
                    </p>
                  </td>
                  <td className="px-3 py-2">{OFFER_KINDS[o.kind]}</td>
                  <td className="px-3 py-2">
                    <SupplierLink id={o.supplier_id} name={o.supplier_name} />
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {formatMoney(o.sell, o.currency)}
                    <span className="block text-[11px] text-muted-foreground">
                      {o.pricing === "person" ? "للفرد" : "للحجز"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {o.min_sell !== null ? formatMoney(o.min_sell, o.currency) : "—"}
                  </td>
                  {showCost && (
                    <td className="px-3 py-2 text-end tabular-nums">
                      {o.cost !== null ? formatMoney(o.cost, o.currency) : "—"}
                    </td>
                  )}
                  <td className="px-3 py-2 text-xs">
                    {!o.is_active
                      ? "موقوف"
                      : o.valid_from || o.valid_to
                        ? `${dateAr(o.valid_from) || "…"} ← ${dateAr(o.valid_to) || "…"}`
                        : "دايمًا"}
                  </td>
                  {canEdit && (
                    <td className="px-2">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label={`تعديل ${o.title}`}
                        onClick={() => setEdit(o)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {edit && (
        <OfferDialog
          offer={edit === "new" ? null : edit}
          kind={kind || "flight"}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}
