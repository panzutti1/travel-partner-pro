import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChildBandsEditor } from "@/features/operations/ChildBandsEditor";
import {
  bandsJson,
  bandsToRows,
  bandsWithMargin,
  bandText,
  parseBands,
  rowsToBands,
  type BandRow,
} from "@/features/operations/child-bands";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Search, Tag, UserRound } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect, PageHeader, SelectField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  accommodationsQuery,
  categoriesQuery,
  governoratesQuery,
  roomTypesQuery,
  type AccommodationListRow,
} from "@/features/master-data/api";
import { FormError, NoAccess, TextAreaField } from "@/features/master-data/components";
import {
  opsKeys,
  saveStayRate,
  sellPricingQuery,
  type CostSeasonRow,
  type SellSeasonRow,
  type StayRateRoom,
} from "@/features/operations/api";
import {
  MEAL_PLANS,
  dateAr,
  formatMoney,
  todayIso,
  weekendText,
} from "@/features/operations/model";
import { Badge, CustomerPicker, type PickedCustomer } from "@/features/operations/components";
import { DatePricesDialog } from "@/features/hotels/HotelSeasons";

export const Route = createFileRoute("/_authenticated/sell-pricing")({
  head: () => ({
    meta: [
      { title: "تسعير البيع — Valley X" },
      {
        name: "description",
        content: "الإدارة المالية تحدد سعر البيع والحد الأدنى للبيع لكل فترة تكلفة.",
      },
      { property: "og:title", content: "تسعير البيع — Valley X" },
      {
        property: "og:description",
        content: "الإدارة المالية تحدد سعر البيع والحد الأدنى للبيع لكل فترة تكلفة.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SellPricing,
});

const mealLabel = (m: string) => MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS];
const n2 = (v: string) => (v.trim() === "" ? null : Number(v));
const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

type Row = {
  cost: CostSeasonRow;
  hotel: AccommodationListRow | undefined;
  general: SellSeasonRow | undefined;
  special: SellSeasonRow[];
  status: "needed" | "partial" | "priced";
  belowCost: boolean;
};

function isGeneral(s: SellSeasonRow) {
  return !s.customer_party_id && !s.category_id;
}

function SellPricing() {
  const { allows } = useAuth();
  const canSee = allows("sell_prices.manage") || allows("supplier_costs.view");
  const data = useQuery({ ...sellPricingQuery, enabled: canSee });
  const hotels = useQuery(accommodationsQuery);
  const governorates = useQuery(governoratesQuery);
  const roomTypes = useQuery(roomTypesQuery);
  const [q, setQ] = useState("");
  const [gov, setGov] = useState("");
  const [status, setStatus] = useState("needed");
  const [current, setCurrent] = useState(true);
  const [dialog, setDialog] = useState<
    | { kind: "price"; row: Row; sell: SellSeasonRow | undefined; special: boolean }
    | { kind: "days"; row: Row; sell: SellSeasonRow }
    | null
  >(null);
  const codeOf = (id: string) => roomTypes.data?.find((t) => t.id === id)?.code ?? "?";

  const rows: Row[] = useMemo(() => {
    if (!data.data) return [];
    const { cost, sell } = data.data;
    return cost.map((c) => {
      const linked = sell.filter((s) => s.cost_rate_id === c.id);
      const general =
        linked.find(isGeneral) ??
        sell.find(
          (s) =>
            isGeneral(s) &&
            !s.cost_rate_id &&
            s.accommodation_id === c.accommodation_id &&
            s.meal_plan === c.meal_plan &&
            s.currency === c.currency &&
            s.valid_from <= c.valid_from &&
            s.valid_to >= c.valid_to,
        );
      const special = linked.filter((s) => !isGeneral(s));
      const priced = c.rooms.filter((cr) =>
        general?.rooms.some((sr) => sr.room_type_id === cr.room_type_id),
      ).length;
      const belowCost = Boolean(
        general?.rooms.some((sr) => {
          const cr = c.rooms.find((x) => x.room_type_id === sr.room_type_id);
          if (!cr) return false;
          const minWd = sr.min_weekday_price ?? sr.weekday_price;
          const minWe = sr.min_weekend_price ?? sr.weekend_price ?? minWd;
          return minWd < cr.weekday_price || minWe < (cr.weekend_price ?? cr.weekday_price);
        }),
      );
      return {
        cost: c,
        hotel: hotels.data?.find((h) => h.id === c.accommodation_id),
        general,
        special,
        status:
          !general || priced === 0 ? "needed" : priced < c.rooms.length ? "partial" : "priced",
        belowCost,
      };
    });
  }, [data.data, hotels.data]);

  if (!canSee) return <NoAccess what="تسعير البيع" />;
  const today = todayIso();
  const key = q.trim().toLowerCase();
  const visible = rows
    .filter((r) => !current || r.cost.valid_to >= today)
    .filter((r) => !gov || r.hotel?.destination?.governorate_id === gov)
    .filter((r) => !key || (r.hotel?.name ?? "").toLowerCase().includes(key))
    .filter((r) =>
      status === "all" ? true : status === "needed" ? r.status !== "priced" : r.status === "priced",
    )
    .sort(
      (a, b) =>
        (a.hotel?.name ?? "").localeCompare(b.hotel?.name ?? "") ||
        a.cost.valid_from.localeCompare(b.cost.valid_from),
    );
  const needed = rows.filter((r) => r.status !== "priced" && r.cost.valid_to >= today).length;
  const canEdit = allows("sell_prices.manage");
  return (
    <>
      <PageHeader
        title="تسعير البيع"
        description="كل فترة تكلفة يدخلها التعاقدات في صفحة الفندق تظهر هنا. حدد سعر البيع والحد الأدنى للبيع لكل نوع غرفة؛ الحجوزات تبيع بأي سعر بين الحد الأدنى وسعر البيع، والأقل من الحد الأدنى يحتاج موافقة المدير."
      />
      {needed > 0 && (
        <p className="mb-3 rounded-md border border-warn/40 bg-warn/10 p-2 text-sm">
          {needed} فترة تكلفة بحاجة لتسعير بيع — لن تظهر للحجوزات بسعر حتى تُسعّر.
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-56">
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="اسم الفندق"
            aria-label="بحث"
            className="pe-8"
          />
        </div>
        <NativeSelect
          aria-label="الحالة"
          className="w-auto"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="needed">بحاجة لتسعير</option>
          <option value="priced">مسعّر</option>
          <option value="all">الكل</option>
        </NativeSelect>
        <NativeSelect
          aria-label="المحافظة"
          className="w-auto"
          value={gov}
          onChange={(e) => setGov(e.target.value)}
        >
          <option value="">كل المحافظات</option>
          {governorates.data?.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="الفترة"
          className="w-auto"
          value={current ? "current" : "all"}
          onChange={(e) => setCurrent(e.target.value === "current")}
        >
          <option value="current">الحالية والقادمة</option>
          <option value="all">كل الفترات</option>
        </NativeSelect>
      </div>
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !data.data ? (
        <Loading label="جارٍ التحميل" />
      ) : visible.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          {status === "needed" ? "كل فترات التكلفة مسعّرة." : "لا توجد فترات مطابقة."}
        </p>
      ) : (
        <div className="space-y-3">
          {visible.map((r) => (
            <article key={r.cost.id} className="rounded-lg border bg-card">
              <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
                <div>
                  <p className="font-semibold">
                    {r.hotel ? (
                      <Link
                        to="/hotel"
                        search={{ id: r.hotel.id }}
                        className="text-primary hover:underline"
                      >
                        {r.hotel.name}
                      </Link>
                    ) : (
                      "—"
                    )}
                    <span className="ms-2 text-sm font-normal text-muted-foreground">
                      {r.hotel?.destination?.name ?? ""}
                    </span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {dateAr(r.cost.valid_from)} ← {dateAr(r.cost.valid_to)} ·{" "}
                    {mealLabel(r.cost.meal_plan)} · {r.cost.currency} ·{" "}
                    {r.cost.supplier_party_id === r.hotel?.supplier_party_id
                      ? "من الفندق نفسه"
                      : `عن طريق: ${r.cost.supplier?.name ?? "—"}`}
                    {r.hotel && ` · الويك إند: ${weekendText(r.hotel.weekend_days)}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.belowCost && <Badge status="cancelled" label="أقل من التكلفة" />}
                  <Badge
                    status={
                      r.status === "priced"
                        ? "confirmed"
                        : r.status === "partial"
                          ? "priced"
                          : "new"
                    }
                    label={
                      r.status === "priced"
                        ? "مسعّر"
                        : r.status === "partial"
                          ? "تسعير ناقص"
                          : "بحاجة لتسعير"
                    }
                  />
                </div>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 text-start font-medium">الغرفة</th>
                      <th className="px-4 py-2 text-start font-medium">التكلفة (وسط / ويك إند)</th>
                      <th className="px-4 py-2 text-start font-medium">سعر البيع</th>
                      <th className="px-4 py-2 text-start font-medium">الحد الأدنى للبيع</th>
                      <th className="px-4 py-2 text-start font-medium">الربح على البيع</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.cost.rooms.map((cr) => {
                      const sr = r.general?.rooms.find((x) => x.room_type_id === cr.room_type_id);
                      return (
                        <tr key={cr.id} className="border-t">
                          <td className="px-4 py-1.5 font-medium" dir="ltr">
                            {codeOf(cr.room_type_id)}
                          </td>
                          <td className="px-4 py-1.5 tabular-nums">
                            {pair(cr.weekday_price, cr.weekend_price, r.cost.currency)}
                          </td>
                          <td className="px-4 py-1.5 tabular-nums">
                            {sr ? (
                              pair(sr.weekday_price, sr.weekend_price, r.cost.currency)
                            ) : (
                              <span className="text-bad">—</span>
                            )}
                          </td>
                          <td className="px-4 py-1.5 tabular-nums">
                            {sr ? minPair(sr, r.cost.currency) : "—"}
                          </td>
                          <td className="px-4 py-1.5 tabular-nums text-muted-foreground">
                            {sr ? marginText(sr.weekday_price, cr.weekday_price) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                    {r.cost.child_price !== null && (
                      <tr className="border-t text-muted-foreground">
                        <td className="px-4 py-1.5">طفل</td>
                        <td className="px-4 py-1.5 tabular-nums">
                          {pair(r.cost.child_price, r.cost.child_weekend_price, r.cost.currency)}
                        </td>
                        <td className="px-4 py-1.5 tabular-nums">
                          {r.general?.child_price != null
                            ? pair(
                                r.general.child_price,
                                r.general.child_weekend_price,
                                r.cost.currency,
                              )
                            : "—"}
                        </td>
                        <td className="px-4 py-1.5 tabular-nums">
                          {r.general?.child_min_price != null
                            ? formatMoney(r.general.child_min_price, r.cost.currency)
                            : r.general
                              ? "= البيع"
                              : "—"}
                        </td>
                        <td />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <footer className="flex flex-wrap items-center gap-2 border-t px-4 py-2">
                {canEdit && (
                  <Button
                    size="sm"
                    onClick={() =>
                      setDialog({ kind: "price", row: r, sell: r.general, special: false })
                    }
                  >
                    <Tag className="size-4" />
                    {r.general ? "تعديل سعر البيع" : "تسعير البيع"}
                  </Button>
                )}
                {r.general && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      r.general && setDialog({ kind: "days", row: r, sell: r.general })
                    }
                  >
                    <CalendarDays className="size-4" />
                    أيام خاصة ({r.general.dates[0]?.count ?? 0})
                  </Button>
                )}
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setDialog({ kind: "price", row: r, sell: undefined, special: true })
                    }
                  >
                    <UserRound className="size-4" />
                    سعر خاص لعميل أو فئة
                  </Button>
                )}
                {r.special.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setDialog({ kind: "price", row: r, sell: s, special: true })}
                    className="rounded-full border px-2 py-0.5 text-xs hover:bg-muted disabled:hover:bg-transparent"
                  >
                    {s.customer ? `عميل: ${s.customer.name}` : `فئة: ${s.category?.name ?? ""}`}
                  </button>
                ))}
              </footer>
            </article>
          ))}
        </div>
      )}
      {dialog?.kind === "price" && dialog.row.hotel && (
        <SellPriceDialog
          cost={dialog.row.cost}
          hotel={dialog.row.hotel}
          sell={dialog.sell}
          special={dialog.special}
          codeOf={codeOf}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "days" && dialog.row.hotel && (
        <DatePricesDialog
          hotel={dialog.row.hotel}
          season={dialog.sell}
          onClose={() => {
            setDialog(null);
            void data.refetch();
          }}
        />
      )}
    </>
  );
}

function pair(wd: number, we: number | null, cur: string) {
  return (
    <>
      {formatMoney(wd, cur)}
      {we !== null && we !== wd && (
        <span className="text-muted-foreground"> / {formatMoney(we, cur)}</span>
      )}
    </>
  );
}
function minPair(sr: StayRateRoom, cur: string) {
  if (sr.min_weekday_price === null && sr.min_weekend_price === null)
    return <span className="text-muted-foreground">= سعر البيع</span>;
  return pair(sr.min_weekday_price ?? sr.weekday_price, sr.min_weekend_price, cur);
}
function marginText(sell: number, cost: number) {
  const m = sell - cost;
  const pct = cost > 0 ? Math.round((m / cost) * 1000) / 10 : 0;
  return (
    <span className={m < 0 ? "text-bad" : ""}>
      {formatMoney(m, "")} ({pct}%)
    </span>
  );
}

type Cell = { sellWd: string; sellWe: string; minWd: string; minWe: string };

function SellPriceDialog({
  cost,
  hotel,
  sell,
  special,
  codeOf,
  onClose,
}: {
  cost: CostSeasonRow;
  hotel: AccommodationListRow;
  sell: SellSeasonRow | undefined;
  special: boolean;
  codeOf: (id: string) => string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const categories = useQuery({ ...categoriesQuery, enabled: special });
  const [scope, setScope] = useState<"category" | "customer">(
    sell?.category_id ? "category" : "customer",
  );
  const [category, setCategory] = useState(sell?.category_id ?? "");
  const [customer, setCustomer] = useState<PickedCustomer | null>(
    sell?.customer && sell.customer_party_id
      ? { id: sell.customer_party_id, code: sell.customer.code, name: sell.customer.name }
      : null,
  );
  const [cells, setCells] = useState<Record<string, Cell>>(() => {
    const out: Record<string, Cell> = {};
    for (const cr of cost.rooms) {
      const sr = sell?.rooms.find((x) => x.room_type_id === cr.room_type_id);
      out[cr.room_type_id] = {
        sellWd: str(sr?.weekday_price),
        sellWe: sr && sr.weekend_price !== sr.weekday_price ? str(sr.weekend_price) : "",
        minWd: str(sr?.min_weekday_price),
        minWe: str(sr?.min_weekend_price),
      };
    }
    return out;
  });
  const [child, setChild] = useState<Cell>({
    sellWd: str(sell?.child_price),
    sellWe:
      sell && sell.child_weekend_price !== sell.child_price ? str(sell.child_weekend_price) : "",
    minWd: str(sell?.child_min_price),
    minWe: str(sell?.child_min_weekend_price),
  });
  const costBands = parseBands(cost.child_bands);
  const [bands, setBands] = useState<BandRow[]>(() => bandsToRows(parseBands(sell?.child_bands)));
  const [mode, setMode] = useState<"pct" | "amount">("pct");
  const [sellMargin, setSellMargin] = useState("");
  const [minMargin, setMinMargin] = useState("");
  const [notes, setNotes] = useState(sell?.notes ?? "");
  const [error, setError] = useState("");
  const cur = cost.currency;

  const apply = (base: number | null, m: string) => {
    if (base === null || m.trim() === "") return "";
    const v = Number(m);
    return String(round2(mode === "pct" ? base * (1 + v / 100) : base + v));
  };
  const fill = () => {
    const next: Record<string, Cell> = {};
    for (const cr of cost.rooms) {
      const we =
        cr.weekend_price !== null && cr.weekend_price !== cr.weekday_price
          ? cr.weekend_price
          : null;
      next[cr.room_type_id] = {
        sellWd: apply(cr.weekday_price, sellMargin),
        sellWe: apply(we, sellMargin),
        minWd: apply(cr.weekday_price, minMargin),
        minWe: apply(we, minMargin),
      };
    }
    setCells(next);
    if (costBands.length)
      setBands(
        bandsWithMargin(
          costBands,
          (b) => apply(b, sellMargin),
          (b) => apply(b, minMargin),
        ),
      );
    if (cost.child_price !== null) {
      const we =
        cost.child_weekend_price !== null && cost.child_weekend_price !== cost.child_price
          ? cost.child_weekend_price
          : null;
      setChild({
        sellWd: apply(cost.child_price, sellMargin),
        sellWe: apply(we, sellMargin),
        minWd: apply(cost.child_price, minMargin),
        minWe: apply(we, minMargin),
      });
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      if (special && scope === "customer" && !customer) throw new Error("اختر العميل");
      if (special && scope === "category" && !category) throw new Error("اختر الفئة");
      const rooms = [];
      for (const cr of cost.rooms) {
        const c = cells[cr.room_type_id];
        const code = codeOf(cr.room_type_id);
        if (!c || c.sellWd.trim() === "") {
          if (c && (c.sellWe || c.minWd || c.minWe))
            throw new Error(`أدخل سعر البيع للغرفة ${code}`);
          continue;
        }
        const wd = Number(c.sellWd);
        const we = n2(c.sellWe);
        const mwd = n2(c.minWd);
        const mwe = n2(c.minWe);
        if (!(wd > 0) || (we !== null && !(we > 0)))
          throw new Error(`سعر البيع للغرفة ${code} غير صالح`);
        if (mwd !== null && !(mwd > 0 && mwd <= wd))
          throw new Error(`الحد الأدنى للغرفة ${code} يجب أن يكون أقل من أو يساوي سعر البيع`);
        if (mwe !== null && !(mwe > 0 && mwe <= (we ?? wd)))
          throw new Error(
            `الحد الأدنى للويك إند للغرفة ${code} يجب أن يكون أقل من أو يساوي سعر البيع`,
          );
        rooms.push({
          room_type_id: cr.room_type_id,
          weekday: wd,
          weekend: we,
          minWeekday: mwd,
          minWeekend: mwe,
        });
      }
      if (!rooms.length) throw new Error("أدخل سعر البيع لنوع غرفة واحد على الأقل");
      const cwd = n2(child.sellWd);
      const cwe = n2(child.sellWe);
      const cmwd = n2(child.minWd);
      const cmwe = n2(child.minWe);
      if (cwd === null && (cwe !== null || cmwd !== null || cmwe !== null))
        throw new Error("أدخل سعر بيع الطفل لوسط الأسبوع");
      if (cmwd !== null && cwd !== null && cmwd > cwd)
        throw new Error("الحد الأدنى للطفل أعلى من سعر البيع");
      if (cmwe !== null && cmwe > (cwe ?? cwd ?? 0))
        throw new Error("الحد الأدنى للطفل أعلى من سعر البيع");
      const childBands = rowsToBands(bands, true);
      await saveStayRate(
        {
          kind: "sell",
          accommodation_id: cost.accommodation_id,
          supplier_party_id: null,
          customer_party_id: special && scope === "customer" ? (customer?.id ?? null) : null,
          category_id: special && scope === "category" ? category : null,
          currency: cost.currency,
          valid_from: cost.valid_from,
          valid_to: cost.valid_to,
          meal_plan: cost.meal_plan,
          child_price: cwd,
          child_weekend_price: cwe,
          child_min_price: cmwd,
          child_min_weekend_price: cmwe,
          child_bands: bandsJson(childBands),
          cost_rate_id: cost.id,
          status: "active",
          notes: notes.trim(),
        },
        rooms,
        sell?.id,
      );
    },
    onSuccess: () => {
      toast.success("تم حفظ سعر البيع");
      void qc.invalidateQueries({ queryKey: ["ops", "sell-pricing"] });
      void qc.invalidateQueries({ queryKey: opsKeys.rates(cost.accommodation_id) });
      void qc.invalidateQueries({ queryKey: opsKeys.calendar(cost.accommodation_id) });
      onClose();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
      void qc.invalidateQueries({ queryKey: ["ops", "sell-pricing"] });
    },
  });

  const input = (value: string, onChange: (v: string) => void, label: string, placeholder = "") => (
    <Input
      type="number"
      min={0}
      step="0.01"
      dir="ltr"
      aria-label={label}
      placeholder={placeholder}
      className="h-8 w-full min-w-20 text-end tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  const setCell = (id: string, k: keyof Cell, v: string) =>
    setCells((s) => ({
      ...s,
      [id]: { ...(s[id] ?? { sellWd: "", sellWe: "", minWd: "", minWe: "" }), [k]: v },
    }));
  const below = (v: string, base: number) => v.trim() !== "" && Number(v) < base;

  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={special ? "سعر بيع خاص" : sell ? "تعديل سعر البيع" : "تسعير البيع"}
      description={`${hotel.name} — ${dateAr(cost.valid_from)} ← ${dateAr(cost.valid_to)} · ${mealLabel(cost.meal_plan)} · ${cur}`}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      {special && (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="ينطبق على"
            value={scope}
            disabled={Boolean(sell)}
            onChange={(e) => setScope(e.target.value === "category" ? "category" : "customer")}
            hint="السعر الخاص يغلب السعر العام لهذا العميل أو الفئة"
          >
            <option value="customer">عميل محدد</option>
            <option value="category">فئة عملاء</option>
          </SelectField>
          {scope === "customer" ? (
            <CustomerPicker value={customer} onChange={setCustomer} disabled={Boolean(sell)} />
          ) : (
            <SelectField
              label="الفئة"
              value={category}
              disabled={Boolean(sell)}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">اختر</option>
              {(categories.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-md border border-dashed p-3 text-sm">
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">طريقة الحساب</span>
          <NativeSelect
            className="h-8 w-auto"
            value={mode}
            onChange={(e) => setMode(e.target.value === "amount" ? "amount" : "pct")}
          >
            <option value="pct">نسبة % على التكلفة</option>
            <option value="amount">مبلغ ثابت على التكلفة</option>
          </NativeSelect>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">هامش سعر البيع</span>
          {input(
            sellMargin,
            setSellMargin,
            "هامش البيع",
            mode === "pct" ? "مثلًا 20" : "مثلًا 500",
          )}
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">هامش الحد الأدنى</span>
          {input(
            minMargin,
            setMinMargin,
            "هامش الحد الأدنى",
            mode === "pct" ? "مثلًا 10" : "مثلًا 250",
          )}
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={fill}
          disabled={!sellMargin.trim()}
        >
          احسب من التكلفة
        </Button>
        <p className="w-full text-xs text-muted-foreground">
          اختياري: يملأ الجدول من التكلفة، وبعدها تقدر تعدّل أي رقم.
        </p>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-2 text-start font-medium" rowSpan={2}>
                الغرفة
              </th>
              <th className="px-2 pt-2 text-center font-medium" colSpan={2}>
                التكلفة
              </th>
              <th className="px-2 pt-2 text-center font-medium" colSpan={2}>
                سعر البيع
              </th>
              <th className="px-2 pt-2 text-center font-medium" colSpan={2}>
                الحد الأدنى للبيع
              </th>
            </tr>
            <tr>
              {["وسط", "ويك إند", "وسط", "ويك إند", "وسط", "ويك إند"].map((h, i) => (
                <th key={i} className="px-2 pb-2 text-start font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cost.rooms.map((cr) => {
              const c = cells[cr.room_type_id] ?? { sellWd: "", sellWe: "", minWd: "", minWe: "" };
              const code = codeOf(cr.room_type_id);
              const cwe = cr.weekend_price ?? cr.weekday_price;
              return (
                <tr key={cr.id} className="border-t">
                  <td className="px-2 py-1.5 font-medium" dir="ltr">
                    {code}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                    {formatMoney(cr.weekday_price, "")}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                    {formatMoney(cwe, "")}
                  </td>
                  <td
                    className={cn("px-2 py-1.5", below(c.sellWd, cr.weekday_price) && "bg-bad/10")}
                  >
                    {input(
                      c.sellWd,
                      (v) => setCell(cr.room_type_id, "sellWd", v),
                      `${code} بيع وسط`,
                    )}
                  </td>
                  <td className={cn("px-2 py-1.5", below(c.sellWe, cwe) && "bg-bad/10")}>
                    {input(
                      c.sellWe,
                      (v) => setCell(cr.room_type_id, "sellWe", v),
                      `${code} بيع ويك إند`,
                      "= الوسط",
                    )}
                  </td>
                  <td
                    className={cn("px-2 py-1.5", below(c.minWd, cr.weekday_price) && "bg-bad/10")}
                  >
                    {input(
                      c.minWd,
                      (v) => setCell(cr.room_type_id, "minWd", v),
                      `${code} أدنى وسط`,
                      "= البيع",
                    )}
                  </td>
                  <td className={cn("px-2 py-1.5", below(c.minWe, cwe) && "bg-bad/10")}>
                    {input(
                      c.minWe,
                      (v) => setCell(cr.room_type_id, "minWe", v),
                      `${code} أدنى ويك إند`,
                      "= الوسط",
                    )}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t bg-muted/20">
              <td className="px-2 py-1.5">طفل</td>
              <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                {cost.child_price === null ? "—" : formatMoney(cost.child_price, "")}
              </td>
              <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                {cost.child_price === null
                  ? "—"
                  : formatMoney(cost.child_weekend_price ?? cost.child_price, "")}
              </td>
              <td className="px-2 py-1.5">
                {input(child.sellWd, (v) => setChild({ ...child, sellWd: v }), "طفل بيع وسط")}
              </td>
              <td className="px-2 py-1.5">
                {input(
                  child.sellWe,
                  (v) => setChild({ ...child, sellWe: v }),
                  "طفل بيع ويك إند",
                  "= الوسط",
                )}
              </td>
              <td className="px-2 py-1.5">
                {input(
                  child.minWd,
                  (v) => setChild({ ...child, minWd: v }),
                  "طفل أدنى وسط",
                  "= البيع",
                )}
              </td>
              <td className="px-2 py-1.5">
                {input(
                  child.minWe,
                  (v) => setChild({ ...child, minWe: v }),
                  "طفل أدنى ويك إند",
                  "= الوسط",
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {costBands.length > 0 && (
        <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs">
          <p className="mb-1 font-semibold">سياسة الأطفال في التكلفة:</p>
          <ul className="space-y-0.5">
            {costBands.map((b, i) => (
              <li key={i}>{bandText(b, (n) => formatMoney(n, cur))}</li>
            ))}
          </ul>
        </div>
      )}
      <ChildBandsEditor rows={bands} onChange={setBands} currency={cur} sell />
      <p className="text-xs text-muted-foreground">
        السعر للغرفة في الليلة ({cur}). الخانة الحمراء أقل من التكلفة. الحد الأدنى الفارغ = لا يُباع
        أقل من سعر البيع إلا بموافقة المدير. لأيام بعينها (رأس السنة…) استخدم «أيام خاصة» بعد الحفظ.
      </p>
      <TextAreaField
        label="ملاحظات"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
