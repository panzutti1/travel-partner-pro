// «شيت التسكين للحجز كله» while booking (owner 2026-11-19: «sheet wa7d le koll»): one sheet for every
// hotel period of the booking, each room with its dates. The agent sets the dates, the customer fills the
// names, and it comes back here (contracted hotels) or on the booking page after booking (every hotel).
import { useRef, useState } from "react";
import { CalendarRange, Download, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { dateAr } from "@/features/operations/model";
import { periodLabel, splitGroupRows } from "@/features/hotel-bookings/rooming";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { applyDraftSheet, draftGroupViews, type Line, type Pax } from "./model";

export function DraftGroupRooming({
  lines,
  pax,
  hotelName,
  customerName,
  onLines,
}: {
  lines: readonly Line[];
  pax: readonly Pax[];
  hotelName: (id: string) => string;
  customerName: string;
  onLines: (next: Line[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "sheet" | "read">("");
  const views = draftGroupViews(lines, pax, hotelName, customerName) as unknown as BookingDetail[];
  if (views.length < 2) return null;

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
      const { readRoomingSheet } = await import("@/features/hotel-bookings/rooming-excel");
      const sheet = await readRoomingSheet(await file.arrayBuffer());
      if (!sheet.periods) throw new Error("ده مش شيت التسكين للحجز كله اللي نزل من هنا");
      const byLine = splitGroupRows(sheet.rows);
      const now = new Set(views.map((v) => v.reservation_id));
      const gone = sheet.periods.filter((p) => !now.has(p.id));
      const res = applyDraftSheet(lines, byLine);
      onLines(res.lines);
      toast.success(
        [
          `اتملت أسماء ${res.filled} غرفة`,
          res.outside
            ? `أسماء الفندق الخارجي (${res.outside}) ارفعها بنفس الشيت من صفحة الحجز بعد الحجز`
            : "",
          gone.length ? `فيه فترة اتشالت أو اتغيرت من ساعة ما الشيت نزل` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر قراية الشيت");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="rounded-xl border border-lime/70 bg-lime/15 p-3">
      <p className="flex items-center gap-2 font-semibold">
        <CalendarRange className="size-4 text-primary" />
        شيت التسكين للحجز كله — {views.length} فترات
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        حط التواريخ والغرف في كل فترة الأول، ونزّل شيت واحد للعميل فيه كل الغرف وكل صف بتاريخه. لما
        يرجع ارفعه هنا أو من صفحة الحجز بعد الحجز.
      </p>
      <ul className="mt-1.5 space-y-0.5 text-xs">
        {views.map((v, i) => (
          <li key={v.reservation_id} className="tabular-nums">
            <b>{i + 1})</b> {v.hotel.name} · {periodLabel(v, dateAr)} ·{" "}
            {v.rooms.reduce((s, r) => s + r.qty, 0)} غرفة
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy !== ""} onClick={() => void download()}>
          {busy === "sheet" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          نزّل شيت واحد للعميل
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
          ارفع الشيت بعد ما يتملي
        </Button>
        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          aria-label="شيت التسكين للحجز كله"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void read(f);
          }}
        />
      </div>
    </div>
  );
}
