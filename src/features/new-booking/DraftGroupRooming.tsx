// «شيت التسكين» of a hotel card with its periods, while booking (owner 2026-11-19: «sheet wa7d le koll …
// 23adel date aw ay 7aga w system yafhmhaa»): one sheet, every room with its own check-in / check-out.
// Read back here: names fill the rooms, and a room whose dates were changed moves to (or makes) the
// period with those dates.
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { splitGroupRows, type ParsedRow } from "@/features/hotel-bookings/rooming";
import { FreeSheetDialog } from "@/features/hotel-bookings/FreeSheetDialog";
import {
  assignFreeRows,
  bookedTypes,
  freeTypes,
  type FreeExtra,
} from "@/features/hotel-bookings/rooming-free";
import { useHotelTypes } from "@/features/hotel-bookings/hotel-types";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { catalogQuery } from "@/features/hotel-bookings/api";
import {
  applyDraftSheet,
  draftGroupViews,
  type ExternalHotelLine,
  type HotelLine,
  type Pax,
} from "./model";

type Period = HotelLine | ExternalHotelLine;

export function DraftGroupRooming({
  group,
  pax,
  customerName,
  onGroup,
}: {
  group: readonly Period[];
  pax: readonly Pax[];
  customerName: string;
  onGroup: (lines: Period[]) => void;
}) {
  const catalog = useQuery(catalogQuery);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "sheet" | "read">("");
  const [free, setFree] = useState<string[][] | null>(null);
  const main = group[0];
  const ht = useHotelTypes(main?.hotelId ?? "", main?.type === "external_hotel");
  const hotelName = (id: string) => catalog.data?.find((h) => h.id === id)?.name ?? "";
  const views = draftGroupViews(group, pax, hotelName, customerName) as unknown as BookingDetail[];
  if (views.length === 0) return null;

  const download = async () => {
    setBusy("sheet");
    try {
      await (
        await import("@/features/hotel-bookings/rooming-excel")
      ).downloadGroupSheet(views, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الشيت");
    } finally {
      setBusy("");
    }
  };
  const read = async (file: File) => {
    setBusy("read");
    try {
      const { readRoomingSheet, readTable } =
        await import("@/features/hotel-bookings/rooming-excel");
      const t = await readTable(file);
      if (!t.ours) {
        setFree(t.table); // the customer's own sheet: which column is which first
        return;
      }
      const sheet = await readRoomingSheet(await file.arrayBuffer());
      if (!sheet.periods) throw new Error("ده مش شيت التسكين اللي نزل من كارت الفندق ده");
      const mine = new Set(group.map((l) => `L${l.key}`));
      if (!sheet.periods.some((p) => mine.has(p.id)))
        throw new Error("الشيت ده بتاع فندق أو حجز تاني");
      apply(splitGroupRows(sheet.rows));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر قراية الشيت");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  };
  function apply(byLine: Map<string, ParsedRow[]>, extra: FreeExtra[] = []) {
    const res = applyDraftSheet(group, byLine, (l) => ht.byLabel(l), extra);
    onGroup(res.lines);
    for (const i of res.issues) toast.warning(i);
    toast.success(
      [
        res.filled ? `اتملت أسماء ${res.filled} غرفة` : "",
        res.moved ? `${res.moved} غرفة اتغيرت تواريخها — راجع الفترات والسعر` : "",
        res.retyped ? `${res.retyped} غرفة اتغير نوعها — راجع السعر` : "",
        res.added ? `اتضاف ${res.added} غرفة كانت في الشيت ومش في الحجز — راجع السعر` : "",
        res.outside
          ? `أسماء الفندق الخارجي (${res.outside}) ارفعها بنفس الشيت من صفحة الحجز بعد الحجز`
          : "",
      ]
        .filter(Boolean)
        .join(" · ") || "مفيش حاجة اتغيرت",
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-lime/70 bg-lime/15 px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 text-muted-foreground">
        <b className="text-foreground">شيت التسكين{group.length > 1 ? " للفترات كلها" : ""}</b> — كل
        غرفة بتاريخ دخولها وخروجها. العميل يكتب الأسماء ويغيّر أي تاريخ، ولما ترفعه السيستم يظبط
        الفترات.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy !== ""}
        onClick={() => void download()}
      >
        {busy === "sheet" ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <FileSpreadsheet className="size-4" />
        )}
        نزّل الشيت للعميل
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy !== ""}
        onClick={() => input.current?.click()}
      >
        {busy === "read" ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Upload className="size-4" />
        )}
        ارفعه بعد ما يتملي
      </Button>
      {free && (
        <FreeSheetDialog
          table={free}
          types={freeTypes(
            bookedTypes(
              views.map((v) => ({
                id: v.reservation_id,
                hotel: v.hotel.name,
                check_in: v.check_in,
                check_out: v.check_out,
                rooms: v.rooms,
                grouped: true,
              })),
            ),
            ht.labels,
          )}
          onClose={() => setFree(null)}
          onDone={(rows, typeMap) => {
            setFree(null);
            const r = assignFreeRows(
              views.map((v) => ({
                id: v.reservation_id,
                hotel: v.hotel.name,
                check_in: v.check_in,
                check_out: v.check_out,
                rooms: v.rooms,
                grouped: true,
              })),
              rows,
              typeMap,
            );
            r.issues.forEach((i) => toast.warning(i));
            apply(splitGroupRows(r.rows), r.extra);
          }}
        />
      )}
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        aria-label="شيت التسكين"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f);
        }}
      />
    </div>
  );
}
