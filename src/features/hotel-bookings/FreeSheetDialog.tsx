// The customer's own rooming sheet: which column is which (guessed, can be changed), a look at the first
// rows, then the usual preview of the booking (owner 2026-11-19).
import { useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/app/ui";
import {
  FREE_FIELDS,
  findHeader,
  freeRows,
  guessColumns,
  type FreeMap,
  type FreeRow,
} from "./rooming-free";

const colName = (c: number) =>
  c < 26
    ? String.fromCharCode(65 + c)
    : `${String.fromCharCode(64 + Math.floor(c / 26))}${String.fromCharCode(65 + (c % 26))}`;

export function FreeSheetDialog({
  table,
  onDone,
  onClose,
}: {
  table: string[][];
  onDone: (rows: FreeRow[]) => void;
  onClose: () => void;
}) {
  const [head, setHead] = useState(() => Math.max(0, findHeader(table)));
  const [map, setMap] = useState<FreeMap>(() =>
    guessColumns(table[Math.max(0, findHeader(table))] ?? []),
  );
  const headers = table[head] ?? [];
  const width = Math.max(...table.slice(head, head + 50).map((r) => r.length), 0);
  const rows = useMemo(() => freeRows(table, head, map), [table, head, map]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <div className="border-b p-5">
          <DialogTitle>شيت العميل — مين فين؟</DialogTitle>
          <DialogDescription className="mt-1">
            ده مش الشيت بتاعنا، فالسيستم خمّن كل عمود من عنوانه. صحّح اللي غلط، وبعدين هتشوف
            المراجعة قبل أي حفظ.
          </DialogDescription>
          <label className="mt-3 flex items-center gap-2 text-sm">
            صف العناوين
            <NativeSelect
              className="h-8 w-28"
              value={String(head)}
              onChange={(e) => {
                const h = Number(e.target.value);
                setHead(h);
                setMap(guessColumns(table[h] ?? []));
              }}
            >
              {table.slice(0, 30).map((_, i) => (
                <option key={i} value={i}>
                  صف {i + 1}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto p-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {FREE_FIELDS.map(([f, label]) => (
              <label key={f} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0">
                  {label}
                  {f === "name" && <span className="text-bad"> *</span>}
                </span>
                <NativeSelect
                  className="h-8 min-w-0 flex-1"
                  aria-label={label}
                  value={map[f] === undefined ? "" : String(map[f])}
                  onChange={(e) =>
                    setMap((m) => {
                      const next = { ...m };
                      if (e.target.value === "") delete next[f];
                      else next[f] = Number(e.target.value);
                      return next;
                    })
                  }
                >
                  <option value="">مش موجود</option>
                  {Array.from({ length: width }, (_, c) => (
                    <option key={c} value={c}>
                      {colName(c)} — {headers[c] || "(من غير عنوان)"}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 text-start font-medium">الاسم</th>
                  <th className="px-2 py-1.5 text-start font-medium">الغرفة</th>
                  <th className="px-2 py-1.5 text-start font-medium">التليفون</th>
                  <th className="px-2 py-1.5 text-start font-medium">الدخول ← الخروج</th>
                  <th className="px-2 py-1.5 text-start font-medium">ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 8).map((r) => (
                  <tr key={r.row} className="border-t">
                    <td className="px-2 py-1">{r.name || "—"}</td>
                    <td className="px-2 py-1">
                      {[r.type, r.number].filter(Boolean).join(" ") || "—"}
                    </td>
                    <td dir="ltr" className="px-2 py-1 text-end tabular-nums">
                      {r.phone}
                    </td>
                    <td className="px-2 py-1 tabular-nums">
                      {r.checkIn || r.checkOut ? `${r.checkIn || "؟"} ← ${r.checkOut || "؟"}` : ""}
                    </td>
                    <td className="px-2 py-1 text-muted-foreground">{r.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t px-2 py-1.5 text-xs text-muted-foreground">
              {rows.length} غرفة في الشيت{rows.length > 8 ? " — دي أول 8" : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Button
            disabled={map.name === undefined || rows.length === 0}
            onClick={() => onDone(rows)}
          >
            <ArrowLeft className="size-4" /> كمّل للمراجعة
          </Button>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          {map.name === undefined && <span className="text-xs text-bad">اختار عمود الاسم</span>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
