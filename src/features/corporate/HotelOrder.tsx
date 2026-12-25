import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowDown, ArrowUp, Eye, GripVertical, Hotel, ListOrdered, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { HotelCard } from "../../../corporate/src/parts";
import { CSS } from "../../../corporate/src/styles";
import { photoUrl } from "./api";
import { moveHotel } from "./hotelOrderUtils";
import { filteredRates, type OrderedCatalog } from "./siteRates";

type Row = ReturnType<typeof filteredRates>[number];

function visibleRows(catalog: OrderedCatalog, destination: string) {
  return filteredRates(catalog, { d: destination, h: "" }).filter((row) => row.periods.length);
}

function Position({
  index,
  count,
  name,
  move,
}: {
  index: number;
  count: number;
  name: string;
  move: (to: number) => void;
}) {
  return (
    <Input
      dir="ltr"
      aria-label={`ترتيب ${name}`}
      inputMode="numeric"
      className="h-9 w-14 shrink-0 text-center tabular-nums"
      defaultValue={index + 1}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          event.stopPropagation();
          event.currentTarget.value = String(index + 1);
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const input = event.currentTarget;
        const value = input.value
          .trim()
          .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) % 16));
        input.value = String(index + 1);
        const target = Number(value);
        if (!/^\d+$/.test(value) || target < 1 || target > count) {
          toast.error(`اكتب رقم من ١ لـ ${count}`);
          return;
        }
        move(target - 1);
      }}
    />
  );
}

function OrderList({ rows, move }: { rows: Row[]; move: (from: number, to: number) => void }) {
  const dragging = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const clear = () => {
    dragging.current = null;
    setOver(null);
  };

  return (
    <ol className="space-y-2 p-1">
      {rows.map(({ h }, index) => (
        <li
          key={h.slug}
          className={cn(
            "flex items-center gap-2 rounded-lg border bg-card p-2 sm:gap-3",
            over === index && "border-primary bg-accent ring-1 ring-primary",
          )}
          onDragOver={(event) => {
            if (dragging.current === null) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOver(index);
          }}
          onDrop={(event) => {
            if (dragging.current === null) return;
            event.preventDefault();
            move(dragging.current, index);
            clear();
          }}
        >
          <span
            draggable
            className="cursor-grab touch-none p-1 text-muted-foreground active:cursor-grabbing"
            title="اسحب لتغيير الترتيب"
            onDragStart={(event) => {
              dragging.current = index;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", h.slug);
              event.dataTransfer.setDragImage(event.currentTarget.parentElement!, 20, 24);
            }}
            onDragEnd={clear}
          >
            <GripVertical className="size-5" />
          </span>
          <Position
            key={index}
            index={index}
            count={rows.length}
            name={h.name}
            move={(to) => move(index, to)}
          />
          <div className="hidden size-12 shrink-0 place-items-center overflow-hidden rounded-md bg-muted sm:grid">
            {h.card ? (
              <img
                className="size-full object-cover"
                loading="lazy"
                src={photoUrl(h.card)}
                alt=""
              />
            ) : (
              <Hotel className="size-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-medium">{h.name}</p>
            <p className="text-xs text-muted-foreground">{h.destination}</p>
          </div>
          <div className="flex shrink-0">
            <Button
              size="icon"
              variant="ghost"
              disabled={!index}
              aria-label={`طلّع ${h.name} لفوق`}
              onClick={() => move(index, index - 1)}
            >
              <ArrowUp />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={index === rows.length - 1}
              aria-label={`نزّل ${h.name} لتحت`}
              onClick={() => move(index, index + 1)}
            >
              <ArrowDown />
            </Button>
          </div>
        </li>
      ))}
    </ol>
  );
}

function OrderEditor({
  catalog,
  close,
  guard,
}: {
  catalog: OrderedCatalog;
  close: () => void;
  guard: Ref<() => boolean>;
}) {
  const [destination, setDestination] = useState("");
  const [rows, setRows] = useState(() => visibleRows(catalog, ""));
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const original = visibleRows(catalog, destination);
  const dirty = rows.some((row, index) => row.h.slug !== original[index]?.h.slug);
  const destinations = [...new Set(catalog.hotels.map((h) => h.destination).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, "ar"),
  );
  const scroll = useRef<HTMLDivElement>(null);
  const canLeave = () =>
    !saving && (!dirty || window.confirm("تتجاهل التعديلات اللي لسه ما اتحفظتش؟"));
  useImperativeHandle(guard, () => canLeave);

  function changeScope(next: string) {
    if (!canLeave()) return;
    setDestination(next);
    setRows(visibleRows(catalog, next));
    scroll.current?.scrollTo(0, 0);
  }

  async function save() {
    setSaving(true);
    try {
      const { error } = await (supabase as unknown as SupabaseClient).rpc("corp_hotel_order_save", {
        _destination: destination,
        _slugs: rows.map((row) => row.h.slug),
        _revision: catalog.order_revisions?.[destination] ?? 0,
      });
      if (error) throw error;
      toast.success(`اتحفظ ترتيب ${destination || "كل الوجهات"}`);
      close();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent
      dir="rtl"
      className="flex max-h-[90dvh] w-[96vw] max-w-4xl flex-col gap-3 overflow-hidden p-4 sm:p-6"
    >
      <DialogTitle className="pl-8">ترتيب الظهور على موقع الشركات</DialogTitle>
      <DialogDescription>
        {preview
          ? "ده ترتيب الفنادق اللي هيظهر للشركات بعد الحفظ."
          : "اسحب الفندق أو اكتب رقمه واضغط Enter. كل وجهة ليها ترتيب مستقل بعد الحفظ."}
      </DialogDescription>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="الوجهة"
          className="h-9 min-w-36 rounded-md border bg-[var(--field-solid)] px-3 text-sm"
          value={destination}
          disabled={saving}
          onChange={(event) => changeScope(event.target.value)}
        >
          <option value="">كل الوجهات</option>
          {destinations.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <span className="text-sm text-muted-foreground">{rows.length} فندق</span>
        <Button
          className="ms-auto"
          variant="outline"
          disabled={saving}
          onClick={() => {
            setPreview(!preview);
            scroll.current?.scrollTo(0, 0);
          }}
        >
          {preview ? (
            <>
              <ListOrdered /> تعديل الترتيب
            </>
          ) : (
            <>
              <Eye /> معاينة
            </>
          )}
        </Button>
      </div>
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto overscroll-contain">
        {!rows.length ? (
          <p className="py-8 text-center">مفيش فنادق بأسعار سارية في الاختيار ده.</p>
        ) : preview ? (
          <div className="ltc rounded-lg p-3">
            <style>{CSS}</style>
            {rows.map(({ h, periods }, index) => (
              <HotelCard
                key={h.slug}
                h={h}
                periods={periods}
                picture={photoUrl(h.card)}
                actions={<span className="num">{index + 1}</span>}
              />
            ))}
          </div>
        ) : (
          <fieldset disabled={saving}>
            <OrderList
              rows={rows}
              move={(from, to) => setRows((current) => moveHotel(current, from, to))}
            />
          </fieldset>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <Button
          variant="outline"
          disabled={saving}
          onClick={() => {
            if (canLeave()) close();
          }}
        >
          إلغاء
        </Button>
        <Button disabled={!dirty || saving} onClick={save}>
          <Save /> {saving ? "جاري الحفظ…" : "حفظ الترتيب"}
        </Button>
      </div>
    </DialogContent>
  );
}

export function HotelOrderButton() {
  const [open, setOpen] = useState(false);
  const guard = useRef<(() => boolean) | null>(null);
  const client = useQueryClient();
  const queryKey = ["corporate", "hotel-order"];
  const close = () => {
    setOpen(false);
    client.removeQueries({ queryKey });
  };
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("corp_site_catalog");
      if (error) throw error;
      return data as unknown as OrderedCatalog;
    },
    enabled: open,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else if (!guard.current || guard.current()) close();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <ListOrdered /> ترتيب الظهور
        </Button>
      </DialogTrigger>
      {open &&
        (query.isFetching || !query.data ? (
          <DialogContent dir="rtl">
            <DialogTitle>ترتيب الظهور</DialogTitle>
            <DialogDescription>
              {query.isError ? query.error.message : "جاري تحميل الفنادق…"}
            </DialogDescription>
            {query.isError && <Button onClick={() => query.refetch()}>حاول تاني</Button>}
          </DialogContent>
        ) : (
          <OrderEditor catalog={query.data} close={close} guard={guard} />
        ))}
    </Dialog>
  );
}
