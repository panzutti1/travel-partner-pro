// «شيت المستلمين» typed in place: one line per room (name, phone, children, note) — the same look as the
// sheet of «إنشاء حجز». «راجع واحفظ» hands the rows to the same preview the Excel upload uses, so nothing
// is saved before it is checked.
import { useMemo, useState } from "react";
import { StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dateAr, formatMoney } from "@/features/operations/model";
import { PERIOD_EDGE } from "@/features/new-booking/HotelLineCard";
import {
  BAR_FROM,
  NoRooms,
  RoomGridBar,
  RoomGridHead,
  RoomPrice,
  useGridView,
} from "@/features/rooming-grid/RoomGrid";
import type { BookingDetail } from "./api";
import { agesText, typeLabel, type ParsedRow } from "./rooming";

type Row = {
  key: string;
  type: string;
  label: string;
  name: string;
  phone: string;
  notes: string;
  ages: string;
  hadKids: boolean;
  /** selling price of this room (per night / the stay) — an outside hotel has none */
  perNight: number | null;
  total: number | null;
};

export function roomingRows(b: BookingDetail): Row[] {
  const out: Row[] = [];
  for (const r of b.rooms) {
    for (let i = 0; i < r.qty; i++) {
      const ages = (Array.isArray(r.child_ages?.[i]) ? r.child_ages![i]! : [])
        .map(Number)
        .filter(Number.isFinite);
      out.push({
        key: `${r.room_type_id}#${i + 1}`,
        type: typeLabel(r),
        label: `${r.name} ${i + 1}`,
        name: (r.guest_names[i] ?? "").trim(),
        phone: (r.guest_phones?.[i] ?? "").trim(),
        notes: (r.guest_notes?.[i] ?? "").trim(),
        ages: agesText(ages),
        hadKids: ages.length > 0,
        perNight: r.per_night > 0 ? r.per_night : null,
        total: r.unit_total > 0 ? r.unit_total : null,
      });
    }
  }
  return out;
}

/** The rows as the import reads them (a cleared children box = 0 children when the room had some). */
export const toParsed = (rows: readonly Row[]): ParsedRow[] =>
  rows.map((r, i) => ({
    row: i + 1,
    key: r.key,
    type: r.type,
    name: r.name,
    phone: r.phone,
    notes: r.notes,
    kidsCount: r.ages.trim() === "" && r.hadKids ? "0" : "",
    kidsAges: r.ages,
  }));

export type EditedPeriod = { b: BookingDetail; rows: ParsedRow[] };

/** One sheet for every period of a hotel (or the one booking): a heading per period, a line per room. */
export function RoomingEditor({
  members,
  onClose,
  onReview,
}: {
  members: readonly BookingDetail[];
  onClose: () => void;
  onReview: (periods: EditedPeriod[]) => void;
}) {
  const [all, setAll] = useState(() => members.map((m) => roomingRows(m)));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const put = (mi: number, k: string, p: Partial<Row>) =>
    setAll((l) =>
      l.map((rows, i) => (i === mi ? rows.map((r) => (r.key === k ? { ...r, ...p } : r)) : rows)),
    );
  const done = useMemo(() => all.flat().filter((r) => r.name.trim()).length, [all]);
  const total = all.reduce((s, r) => s + r.length, 0);
  const many = members.length > 1;
  const one = members[0]!;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[min(97vw,980px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="border-b py-3 ps-12 pe-5">
          <DialogTitle className="text-lg">
            شيت المستلمين — {many ? one.hotel.name : one.ref}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {many
              ? `${members.length} فترات`
              : `${one.hotel.name} · ${dateAr(one.check_in)} ← ${dateAr(one.check_out)}`}{" "}
            · {done} / {total} اسم. تواريخ الغرف من «عدّل الفندق».
          </DialogDescription>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {members.map((m, mi) => (
            <section
              key={m.reservation_id}
              aria-label={`الفترة ${mi + 1}`}
              className={cn(
                "space-y-1.5",
                many &&
                  cn("rounded-lg border border-s-4 p-2", PERIOD_EDGE[mi % PERIOD_EDGE.length]),
              )}
            >
              {many && (
                <p className="flex flex-wrap items-center gap-2 px-1 text-sm font-medium">
                  الفترة {mi + 1} · {dateAr(m.check_in)} ← {dateAr(m.check_out)}
                  <span className="text-xs font-normal text-muted-foreground" dir="ltr">
                    {m.ref}
                  </span>
                </p>
              )}
              <PeriodSheet
                mi={mi}
                rows={all[mi]!}
                currency={m.currency}
                open={open}
                setOpen={setOpen}
                put={put}
              />
            </section>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Button onClick={() => onReview(members.map((b, i) => ({ b, rows: toParsed(all[i]!) })))}>
            راجع واحفظ
          </Button>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const COLS = "md:grid-cols-[5.5rem_minmax(0,1fr)_9rem_8rem_2rem]";
const COLS_PRICE =
  "md:grid-cols-[5.5rem_minmax(0,1fr)_9rem_8rem_2rem] xl:grid-cols-[5.5rem_minmax(0,1fr)_9rem_8rem_2rem_7.5rem]";
const HEAD = ["الغرفة", "الاسم", "التليفون", "سن الأطفال", ""];

/** The rooms of one period as a table: search / filter / sort, a heading row and a line per room (with its price). */
function PeriodSheet({
  mi,
  rows,
  currency,
  open,
  setOpen,
  put,
}: {
  mi: number;
  rows: readonly Row[];
  currency: string;
  open: Record<string, boolean>;
  setOpen: (f: (o: Record<string, boolean>) => Record<string, boolean>) => void;
  put: (mi: number, k: string, p: Partial<Row>) => void;
}) {
  const items = rows.map((r, i) => ({
    id: r.key,
    no: i + 1,
    type: r.type,
    name: r.name,
    phone: r.phone,
    kids: r.ages.trim() ? r.ages.split(/[\s,،؛;/|+-]+/).filter(Boolean).length : 0,
    total: r.total,
    row: r,
  }));
  const grid = useGridView(items);
  const hasPrice = rows.some((r) => r.total !== null);
  return (
    <div className="space-y-2">
      {items.length >= BAR_FROM && <RoomGridBar g={grid} />}
      <RoomGridHead
        cols={hasPrice ? COLS_PRICE : COLS}
        labels={hasPrice ? [...HEAD, "السعر"] : HEAD}
      />
      <ol className="space-y-1.5" aria-label="شيت التسكين">
        {grid.rows.map(({ row: r }) => {
          const nk = `${mi}:${r.key}`;
          const note = open[nk] || r.notes !== "";
          return (
            <li key={nk} className="rounded-lg border bg-card px-2 py-1.5">
              <div
                className={cn("grid items-center gap-x-2 gap-y-1.5", hasPrice ? COLS_PRICE : COLS)}
              >
                <span className="text-sm font-medium leading-tight">
                  {r.label}
                  {hasPrice && r.total !== null && (
                    <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground xl:hidden">
                      {formatMoney(r.perNight, currency)} / ليلة · {formatMoney(r.total, currency)}
                    </span>
                  )}
                </span>
                <Input
                  className="h-8"
                  aria-label={`اسم ${r.label}`}
                  placeholder="الاسم اللي الغرفة باسمه"
                  maxLength={120}
                  value={r.name}
                  onChange={(e) => put(mi, r.key, { name: e.target.value })}
                />
                <Input
                  className="h-8 tabular-nums"
                  aria-label={`تليفون ${r.label}`}
                  placeholder="التليفون"
                  dir="ltr"
                  inputMode="tel"
                  maxLength={40}
                  value={r.phone}
                  onChange={(e) => put(mi, r.key, { phone: e.target.value })}
                />
                <Input
                  className="h-8 tabular-nums"
                  aria-label={`سن أطفال ${r.label}`}
                  placeholder="سن الأطفال (5، 8)"
                  value={r.ages}
                  onChange={(e) => put(mi, r.key, { ages: e.target.value })}
                />
                <Button
                  type="button"
                  size="icon"
                  variant={r.notes ? "secondary" : "ghost"}
                  className="size-7"
                  aria-label={`ملاحظة ${r.label}`}
                  aria-expanded={note}
                  onClick={() => setOpen((o) => ({ ...o, [nk]: !note }))}
                >
                  <StickyNote className="size-3.5" />
                </Button>
                {hasPrice && (
                  <RoomPrice
                    className="hidden text-end xl:block"
                    perNight={r.perNight}
                    total={r.total}
                    currency={currency}
                  />
                )}
              </div>
              {note && (
                <Input
                  className="mt-1.5 h-8"
                  aria-label={`ملاحظة الغرفة ${r.label}`}
                  placeholder="ملاحظة للفندق (سرير إضافي، دور عالي…)"
                  maxLength={300}
                  value={r.notes}
                  onChange={(e) => put(mi, r.key, { notes: e.target.value })}
                />
              )}
            </li>
          );
        })}
      </ol>
      {grid.rows.length === 0 && <NoRooms />}
    </div>
  );
}
