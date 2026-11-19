// The customer's own rooming sheet (owner 2026-11-19): column by column «ده إيه؟» (guessed from its title,
// changeable), then what each room type written in the sheet means among the booked rooms («دبل»، «فام»،
// «ثلاثي» …), a look at the first rows, then the usual preview of the booking.
import { useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/app/ui";
import { norm } from "./rooming";
import {
  FREE_FIELDS,
  columnValues,
  findHeader,
  freeRows,
  guessColumns,
  guessType,
  type FreeField,
  type FreeMap,
  type FreeRow,
} from "./rooming-free";

const colName = (c: number) =>
  c < 26
    ? String.fromCharCode(65 + c)
    : `${String.fromCharCode(64 + Math.floor(c / 26))}${String.fromCharCode(65 + (c % 26))}`;
const LABEL = Object.fromEntries(FREE_FIELDS) as Record<FreeField, string>;

export function FreeSheetDialog({
  table,
  types,
  onDone,
  onClose,
}: {
  table: string[][];
  /** room types (labels) the written values are matched to: the booked ones, then the hotel's others */
  types: { booked: readonly string[]; other: readonly string[] };
  onDone: (rows: FreeRow[], typeMap: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [head, setHead] = useState(() => Math.max(0, findHeader(table)));
  const [map, setMap] = useState<FreeMap>(() =>
    guessColumns(table[Math.max(0, findHeader(table))] ?? []),
  );
  const [said, setSaid] = useState<Record<string, string>>({});
  const headers = table[head] ?? [];
  const width = Math.max(...table.slice(head, head + 50).map((r) => r.length), 0);
  // only columns that hold something
  const cols = Array.from({ length: width }, (_, c) => c).filter(
    (c) => headers[c]?.trim() || table.slice(head + 1, head + 50).some((r) => r[c]?.trim()),
  );
  const fieldOf = (c: number) =>
    (Object.entries(map) as [FreeField, number][]).find(([, v]) => v === c)?.[0] ?? "";
  const setCol = (c: number, f: FreeField | "") =>
    setMap((m) => {
      const next: FreeMap = {};
      for (const [k, v] of Object.entries(m) as [FreeField, number][])
        if (v !== c && k !== f) next[k] = v;
      if (f) next[f] = c;
      return next;
    });
  const values = map.type === undefined ? [] : columnValues(table, head, map.type);
  const typeMap = Object.fromEntries(
    values.map((v) => [
      norm(v),
      said[norm(v)] ?? (guessType(v, types.booked) || guessType(v, types.other)),
    ]),
  );
  const rows = useMemo(() => freeRows(table, head, map), [table, head, map]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <div className="border-b p-5">
          <DialogTitle>شيت العميل — كل عمود ده إيه؟</DialogTitle>
          <DialogDescription className="mt-1">
            ده مش الشيت بتاعنا. السيستم خمّن كل عمود من عنوانه — صحّح اللي غلط، وقولّه أنواع الغرف
            المكتوبة تبقى إيه. مفيش حاجة بتتحفظ قبل المراجعة.
          </DialogDescription>
          <label className="mt-3 flex items-center gap-2 text-sm">
            العناوين في
            <NativeSelect
              className="h-8 w-28"
              value={String(head)}
              onChange={(e) => {
                const h = Number(e.target.value);
                setHead(h);
                setMap(guessColumns(table[h] ?? []));
                setSaid({});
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
        <div className="max-h-[62vh] space-y-4 overflow-y-auto p-4">
          <ul className="divide-y rounded-lg border">
            {cols.map((c) => {
              const f = fieldOf(c);
              const sample = columnValues(table, head, c).slice(0, 3);
              return (
                <li
                  key={c}
                  className={cn(
                    "grid items-center gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_12rem]",
                    !f && "bg-muted/30",
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      <span className="me-1.5 rounded bg-muted px-1.5 text-xs text-muted-foreground">
                        {colName(c)}
                      </span>
                      {headers[c] || "(من غير عنوان)"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {sample.length ? `مثلًا: ${sample.join(" · ")}` : "فاضي"}
                    </p>
                  </div>
                  <NativeSelect
                    className={cn("h-8", f && "border-primary font-medium")}
                    aria-label={`عمود ${colName(c)} ده إيه؟`}
                    value={f}
                    onChange={(e) => setCol(c, e.target.value as FreeField | "")}
                  >
                    <option value="">مش مهم</option>
                    {FREE_FIELDS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </NativeSelect>
                </li>
              );
            })}
          </ul>
          {map.name === undefined && (
            <p className="text-sm text-bad">قولّه أنهي عمود فيه {LABEL.name}.</p>
          )}

          {values.length > 0 && (
            <section className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-medium">
                أنواع الغرف المكتوبة في الشيت — كل واحدة قصدهم بيها إيه؟
              </p>
              <p className="text-xs text-muted-foreground">
                تقدر تختار أي نوع في الفندق. نوع مش محجوز = غرفة من المحجوز يتغير نوعها، والسعر
                يتحسب تاني (هتشوفه في المراجعة قبل الحفظ).
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {values.map((v) => (
                  <label key={v} className="flex items-center gap-2 text-sm">
                    <span className="w-28 shrink-0 truncate font-medium">«{v}»</span>
                    <span className="text-muted-foreground">=</span>
                    <NativeSelect
                      className="h-8 min-w-0 flex-1"
                      aria-label={`«${v}» يعني`}
                      value={typeMap[norm(v)] ?? ""}
                      onChange={(e) => setSaid((m) => ({ ...m, [norm(v)]: e.target.value }))}
                    >
                      <option value="">مش عارف — أي غرفة فاضية</option>
                      <optgroup label="المحجوز">
                        {types.booked.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </optgroup>
                      {types.other.length > 0 && (
                        <optgroup label="أنواع تانية في الفندق (الغرفة يتغير نوعها)">
                          {types.other.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </NativeSelect>
                  </label>
                ))}
              </div>
            </section>
          )}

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
                      {r.type ? typeMap[norm(r.type)] || `${r.type} (؟)` : "—"}
                      {r.number && <span className="text-muted-foreground"> · {r.number}</span>}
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
            onClick={() =>
              onDone(rows, Object.fromEntries(Object.entries(typeMap).filter(([, l]) => l)))
            }
          >
            <ArrowLeft className="size-4" /> كمّل للمراجعة
          </Button>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
