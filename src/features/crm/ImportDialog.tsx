// «ارفع شيت» (owner 2026-11-21): any Excel / CSV list of companies → each column «ده إيه؟» (guessed from the
// titles) → the rows with a name + phone → `crm_import` (same phone already in the list = skipped, not doubled).
// A manager gives the list to one or more employees (in turn) or leaves it unassigned for anyone to take.
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, LoaderCircle, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/app/ui";
import { readTable } from "@/features/hotel-bookings/rooming-excel";
import { crmKeys, importLeads } from "./api";
import {
  SHEET_FIELDS,
  findHeaderRow,
  guessSheetColumns,
  sheetRows,
  type SheetField,
} from "./model";

type Result = { added: number; skipped: number; bad: number; duplicates: string[] };

export function ImportDialog({
  canManage,
  staff,
  onClose,
}: {
  canManage: boolean;
  staff: { id: string; name: string }[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [header, setHeader] = useState(0);
  const [cols, setCols] = useState<(SheetField | "")[]>([]);
  const [source, setSource] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [reading, setReading] = useState(false);

  const head = table[header] ?? [];
  const rows = useMemo(
    () => (table.length ? sheetRows(table, header, cols) : []),
    [table, header, cols],
  );
  const sample = (i: number) =>
    table
      .slice(header + 1)
      .map((r) => r[i] ?? "")
      .filter(Boolean)
      .slice(0, 2)
      .join(" · ");
  const missing = !cols.includes("company")
    ? "اسم الشركة"
    : !cols.includes("phone")
      ? "التليفون"
      : "";

  async function pick(f: File) {
    setError("");
    setResult(null);
    setReading(true);
    try {
      const t = await readTable(f, 5001);
      const h = findHeaderRow(t.table);
      setTable(t.table);
      setHeader(h);
      setCols(guessSheetColumns(t.table[h] ?? []));
      setFile(f.name);
      if (!source) setSource(f.name.replace(/\.[^.]+$/, "").slice(0, 80));
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر قراءة الملف");
    } finally {
      setReading(false);
    }
  }

  const run = useMutation({
    mutationFn: () => {
      if (missing) throw new Error(`حدد عمود «${missing}»`);
      if (!rows.length) throw new Error("مفيش صفوف فيها اسم وتليفون");
      return importLeads(rows, source.trim(), canManage ? owners : []);
    },
    onSuccess: (r) => {
      setResult(r);
      toast.success(`اتضاف ${r.added}`);
      void qc.invalidateQueries({ queryKey: crmKeys.all });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الاستيراد"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>ارفع شيت عملاء محتملين</DialogTitle>
          <DialogDescription>
            أي شيت Excel أو CSV. قولنا كل عمود فيه إيه، والسيستم يضيف اللي فيه اسم وتليفون ويسيب
            الأرقام المتسجلة قبل كده.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Figure label="اتضافوا" value={result.added} tone="text-emerald-600" />
              <Figure label="متسجلين قبل كده" value={result.skipped} tone="text-amber-600" />
              <Figure label="ناقصين اسم أو رقم" value={result.bad} tone="text-muted-foreground" />
            </div>
            {result.duplicates.length > 0 && (
              <div className="rounded-lg border p-3 text-sm">
                <p className="mb-1 font-medium">أرقام كانت متسجلة (اتسابت زي ما هي):</p>
                <ul className="max-h-40 list-inside list-disc overflow-y-auto text-muted-foreground">
                  {result.duplicates.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setResult(null);
                  setTable([]);
                  setFile("");
                }}
              >
                شيت تاني
              </Button>
              <Button onClick={onClose}>تمام</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <label
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed p-4 hover:bg-muted/50",
                file && "border-solid border-primary/40 bg-primary/5",
              )}
            >
              {reading ? (
                <LoaderCircle className="size-6 animate-spin text-primary" />
              ) : (
                <FileSpreadsheet className="size-6 text-primary" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{file || "اختار الملف"}</span>
                <span className="block text-xs text-muted-foreground">
                  {file
                    ? `${Math.max(0, table.length - header - 1)} صف`
                    : ".xlsx أو .csv — لحد 5000 صف"}
                </span>
              </span>
              <input
                type="file"
                accept=".xlsx,.csv"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void pick(f);
                  e.target.value = "";
                }}
              />
            </label>

            {table.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">صف العناوين:</span>
                  <NativeSelect
                    className="h-8 w-auto"
                    value={header}
                    onChange={(e) => {
                      const h = Number(e.target.value);
                      setHeader(h);
                      setCols(guessSheetColumns(table[h] ?? []));
                    }}
                  >
                    {table.slice(0, 10).map((r, i) => (
                      <option key={i} value={i}>
                        {`صف ${i + 1}: ${r.filter(Boolean).slice(0, 3).join(" · ")}`.slice(0, 70)}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-start font-medium">العمود في الشيت</th>
                        <th className="px-3 py-2 text-start font-medium">أمثلة</th>
                        <th className="px-3 py-2 text-start font-medium">ده إيه؟</th>
                      </tr>
                    </thead>
                    <tbody>
                      {head.map((h, i) => (
                        <tr key={i} className="border-t">
                          <td className="px-3 py-1.5 font-medium">{h || `عمود ${i + 1}`}</td>
                          <td className="max-w-56 truncate px-3 py-1.5 text-muted-foreground">
                            {sample(i)}
                          </td>
                          <td className="px-3 py-1.5">
                            <NativeSelect
                              className={cn("h-8", cols[i] && "border-primary/50 bg-primary/5")}
                              value={cols[i] ?? ""}
                              onChange={(e) => {
                                const v = e.target.value as SheetField | "";
                                setCols((c) =>
                                  c.map((x, j) => (j === i ? v : v && x === v ? "" : x)),
                                );
                              }}
                            >
                              <option value="">مش مهم</option>
                              {SHEET_FIELDS.map(([k, l]) => (
                                <option key={k} value={k}>
                                  {l}
                                </option>
                              ))}
                            </NativeSelect>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">المصدر</span>
                    <Input
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                      maxLength={80}
                    />
                    <span className="block text-xs text-muted-foreground">
                      بيبان في التقارير: أنهي شيت جاب عملاء.
                    </span>
                  </label>
                  {canManage && (
                    <div className="space-y-1.5 text-sm">
                      <span className="font-medium">يتوزع على مين؟</span>
                      <div className="flex flex-wrap gap-1.5">
                        {staff.map((s) => {
                          const on = owners.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() =>
                                setOwners((o) => (on ? o.filter((x) => x !== s.id) : [...o, s.id]))
                              }
                              className={cn(
                                "rounded-full border px-3 py-1 text-xs",
                                on
                                  ? "border-primary bg-primary-solid text-primary-foreground"
                                  : "hover:bg-muted",
                              )}
                            >
                              {s.name}
                            </button>
                          );
                        })}
                      </div>
                      <span className="block text-xs text-muted-foreground">
                        {owners.length === 0
                          ? "محدش = يفضلوا مش متوزعين وأي موظف يكلّم واحد ياخده."
                          : owners.length === 1
                            ? "كلهم للموظف ده."
                            : `بالدور على ${owners.length} موظفين (حوالي ${Math.ceil(rows.length / owners.length)} لكل واحد).`}
                      </span>
                    </div>
                  )}
                </div>
                <p className="text-sm">
                  هيتضاف لحد <b>{rows.length}</b> عميل محتمل
                  {missing && <span className="text-bad"> — حدد عمود «{missing}»</span>}
                </p>
              </>
            )}
            {error && <p className="text-sm text-bad">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose}>
                إلغاء
              </Button>
              <Button
                disabled={!rows.length || Boolean(missing) || run.isPending}
                onClick={() => run.mutate()}
              >
                {run.isPending ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                ضيفهم
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Figure({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-xl border p-3 text-center">
      <p className={cn("tabular text-2xl font-bold", tone)}>{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
