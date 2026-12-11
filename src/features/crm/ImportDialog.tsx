// «استيراد Excel» (owner 2026-11-21; guided steps 2026-12-11): any Excel / CSV list → 1 upload → 2 say what each
// column is (guessed from the titles) and see the first rows → 3 checks before sending: missing / short phones,
// numbers already in the list, the same number twice in the file, close company names → 4 source + who gets
// them → `crm_import`. The checks are a preview only: the server stays the judge (same phone = skipped).
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  CircleX,
  FileSpreadsheet,
  LoaderCircle,
  Upload,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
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
  checkImport,
  findHeaderRow,
  guessSheetColumns,
  sheetRows,
  sources as sourceList,
  type Lead,
  type SheetField,
} from "./model";
import { Avatar, useCrmText } from "./ui";

type Result = { added: number; skipped: number; bad: number; duplicates: string[] };
type Step = 1 | 2 | 3 | 4;

export function ImportDialog({
  canManage,
  staff,
  known,
  onClose,
}: {
  canManage: boolean;
  staff: { id: string; name: string }[];
  known: readonly Lead[];
  onClose: () => void;
}) {
  const { tr, num } = useCrmText();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [header, setHeader] = useState(0);
  const [cols, setCols] = useState<(SheetField | "")[]>([]);
  const [source, setSource] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);

  const head = table[header] ?? [];
  const dataRows = Math.max(0, table.length - header - 1);
  const rows = useMemo(
    () => (table.length ? sheetRows(table, header, cols) : []),
    [table, header, cols],
  );
  const check = useMemo(() => checkImport(rows, known), [rows, known]);
  const knownSources = useMemo(() => sourceList(known), [known]);
  const fieldLabel = (k: SheetField) => SHEET_FIELDS.find(([f]) => f === k)?.[1] ?? k;
  const sample = (i: number) =>
    table
      .slice(header + 1)
      .map((r) => r[i] ?? "")
      .filter(Boolean)
      .slice(0, 2)
      .join(" · ");
  const missing = !cols.includes("company")
    ? tr("اسم الشركة", "company name")
    : !cols.includes("phone")
      ? tr("التليفون", "phone")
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
      setStep(2);
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("تعذر قراءة الملف", "Could not read the file"));
    } finally {
      setReading(false);
    }
  }

  const run = useMutation({
    mutationFn: () => {
      if (missing) throw new Error(tr(`حدد عمود «${missing}»`, `Choose the «${missing}» column`));
      if (!rows.length)
        throw new Error(tr("مفيش صفوف فيها اسم وتليفون", "No rows with a name and phone"));
      return importLeads(rows, source.trim(), canManage ? owners : []);
    },
    onSuccess: (r) => {
      setResult(r);
      toast.success(tr(`اتضاف ${r.added}`, `${r.added} added`));
      void qc.invalidateQueries({ queryKey: crmKeys.all });
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : tr("تعذر الاستيراد", "Import failed")),
  });

  const steps: [Step, string][] = [
    [1, tr("رفع الملف", "Upload")],
    [2, tr("مطابقة الأعمدة", "Map columns")],
    [3, tr("مراجعة البيانات", "Review")],
    [4, tr("التوزيع والتأكيد", "Assign & confirm")],
  ];
  const canNext = step === 2 ? !missing && rows.length > 0 : step === 3 ? check.ready > 0 : false;
  const perOwner = owners.length ? Math.ceil(check.ready / owners.length) : 0;

  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-emerald-600" aria-hidden />
            {tr("استيراد بيانات العملاء المحتملين", "Import leads")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "أي شيت Excel أو CSV. الأرقام المتسجلة قبل كده بتتساب زي ما هي.",
              "Any Excel or CSV sheet. Numbers already in the list are left as they are.",
            )}
          </DialogDescription>
        </DialogHeader>

        {!result && (
          <ol className="flex items-center gap-1 text-xs sm:text-sm">
            {steps.map(([n, l], i) => (
              <li key={n} className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold",
                    step === n
                      ? "border-primary bg-primary text-primary-foreground"
                      : step > n
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : "bg-card text-muted-foreground",
                  )}
                >
                  {step > n ? <CheckCircle2 className="size-4" aria-hidden /> : n}
                </span>
                <span
                  className={cn(
                    "hidden truncate font-semibold sm:inline",
                    step === n ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {l}
                </span>
                {i < steps.length - 1 && <span className="mx-1 h-px flex-1 bg-border" />}
              </li>
            ))}
          </ol>
        )}

        {result ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Figure label={tr("اتضافوا", "Added")} value={result.added} tone="text-emerald-600" />
              <Figure
                label={tr("متسجلين قبل كده", "Already listed")}
                value={result.skipped}
                tone="text-amber-600"
              />
              <Figure
                label={tr("ناقصين اسم أو رقم", "Missing name or phone")}
                value={result.bad}
                tone="text-muted-foreground"
              />
            </div>
            {result.duplicates.length > 0 && (
              <div className="rounded-xl border p-3 text-sm">
                <p className="mb-1 font-semibold">
                  {tr(
                    "أرقام كانت متسجلة (اتسابت زي ما هي):",
                    "Numbers already listed (left as they were):",
                  )}
                </p>
                <ul className="max-h-40 list-inside list-disc overflow-y-auto text-muted-foreground">
                  {result.duplicates.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="flex items-start gap-2 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {tr(
                "العملاء الجداد مالهمش ميعاد أول مكالمة — هتلاقيهم في «المتابعات ← بدون موعد».",
                "New leads have no first-call date yet — find them in «Follow-ups → No call date».",
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setTable([]);
                  setFile("");
                  setStep(1);
                }}
                className="h-10 rounded-xl border px-4 text-sm font-semibold"
              >
                {tr("شيت تاني", "Another sheet")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                {tr("تمام", "Done")}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {step === 1 && (
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    const f = e.dataTransfer.files[0];
                    if (f) void pick(f);
                  }}
                  className={cn(
                    "flex min-h-[200px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition",
                    drag
                      ? "border-primary bg-primary/[0.05]"
                      : "hover:border-primary/50 hover:bg-muted/40",
                  )}
                >
                  {reading ? (
                    <LoaderCircle className="size-10 animate-spin text-primary" aria-hidden />
                  ) : (
                    <UploadCloud className="size-10 text-primary" aria-hidden />
                  )}
                  <span className="font-bold">
                    {tr("اسحب الملف هنا أو اختار من جهازك", "Drop the file here or choose it")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {tr(
                      "Excel (.xlsx) أو CSV — لحد 5000 صف",
                      "Excel (.xlsx) or CSV — up to 5,000 rows",
                    )}
                  </span>
                  <span className="inline-flex h-9 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
                    {tr("اختار الملف", "Choose file")}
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
                <div className="rounded-2xl border bg-muted/30 p-4 text-sm">
                  <p className="mb-2 font-bold">{tr("تعليمات الاستيراد", "Instructions")}</p>
                  <ul className="space-y-1.5 text-xs text-muted-foreground">
                    {[
                      tr(
                        "لازم عمود لاسم الشركة أو العميل",
                        "A column for the company or person name",
                      ),
                      tr(
                        "لازم عمود لرقم التليفون (7 أرقام على الأقل)",
                        "A phone column (7+ digits)",
                      ),
                      tr(
                        "اختياري: المسؤول، الإيميل، المدينة، مهتم بإيه، ملاحظات",
                        "Optional: contact, email, city, interest, notes",
                      ),
                      tr("الرقم المتسجل قبل كده بيتساب", "A number already listed is skipped"),
                    ].map((x) => (
                      <li key={x} className="flex gap-1.5">
                        <CheckCircle2
                          className="mt-0.5 size-3.5 shrink-0 text-emerald-600"
                          aria-hidden
                        />
                        {x}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {step === 2 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-semibold">
                    <FileSpreadsheet className="size-4 text-emerald-600" aria-hidden />
                    {file} · {tr(`${num(dataRows)} صف`, `${num(dataRows)} rows`)}
                  </span>
                  <label className="flex items-center gap-2">
                    <span className="text-muted-foreground">
                      {tr("صف العناوين:", "Header row:")}
                    </span>
                    <NativeSelect
                      className="h-8 w-auto max-w-64"
                      value={header}
                      onChange={(e) => {
                        const h = Number(e.target.value);
                        setHeader(h);
                        setCols(guessSheetColumns(table[h] ?? []));
                      }}
                    >
                      {table.slice(0, 10).map((r, i) => (
                        <option key={i} value={i}>
                          {`${tr("صف", "Row")} ${i + 1}: ${r.filter(Boolean).slice(0, 3).join(" · ")}`.slice(
                            0,
                            70,
                          )}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                </div>
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-start font-semibold">
                          {tr("العمود في الشيت", "Sheet column")}
                        </th>
                        <th className="px-3 py-2 text-start font-semibold">
                          {tr("أمثلة", "Examples")}
                        </th>
                        <th className="px-3 py-2 text-start font-semibold">
                          {tr("ده إيه؟", "What is it?")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {head.map((h, i) => (
                        <tr key={i} className="border-t">
                          <td className="px-3 py-1.5 font-medium">
                            {h || `${tr("عمود", "Column")} ${i + 1}`}
                          </td>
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
                              <option value="">{tr("مش مهم", "Ignore")}</option>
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
                {missing ? (
                  <p className="text-sm text-bad">
                    {tr(`حدد عمود «${missing}»`, `Choose the «${missing}» column`)}
                  </p>
                ) : (
                  rows.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border">
                      <p className="border-b bg-muted/30 px-3 py-2 text-xs font-semibold">
                        {tr("أول الصفوف زي ما هتتسجل", "First rows as they will be saved")}
                      </p>
                      <table className="w-full text-xs">
                        <tbody>
                          {rows.slice(0, 5).map((r, i) => (
                            <tr key={i} className="border-t first:border-t-0">
                              {(["company", "phone", "contact_name", "city"] as SheetField[]).map(
                                (k) => (
                                  <td
                                    key={k}
                                    className="max-w-40 truncate px-3 py-1.5"
                                    title={fieldLabel(k)}
                                    dir={k === "phone" ? "ltr" : undefined}
                                  >
                                    {r[k] ?? "—"}
                                  </td>
                                ),
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}
              </>
            )}

            {step === 3 && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Figure
                    label={tr("جاهزين يتضافوا", "Ready")}
                    value={check.ready}
                    tone="text-emerald-600"
                  />
                  <Figure
                    label={tr("متسجلين قبل كده", "Already listed")}
                    value={check.existing.length}
                    tone="text-amber-600"
                  />
                  <Figure
                    label={tr("متكررين في الملف", "Repeated in file")}
                    value={check.repeated.length}
                    tone="text-amber-600"
                  />
                  <Figure
                    label={tr("ناقصين أو رقم قصير", "Missing / short phone")}
                    value={dataRows - rows.length + check.invalid.length}
                    tone="text-rose-600"
                  />
                </div>
                <Issue
                  tone="amber"
                  title={tr(
                    "الأرقام دي متسجلة عندنا — مش هتتضاف تاني",
                    "Already in the list — will be skipped",
                  )}
                  items={check.existing.map((x) => `${x.company} — ${x.phone} ← ${x.match}`)}
                />
                <Issue
                  tone="amber"
                  title={tr(
                    "نفس الرقم أكتر من مرة في الملف — أول مرة بس هتتضاف",
                    "Same number more than once — only the first is added",
                  )}
                  items={check.repeated.map((x) => `${x.company} — ${x.phone}`)}
                />
                <Issue
                  tone="rose"
                  title={tr(
                    "رقم أقل من 7 أرقام أو اسم ناقص — هيتسابوا",
                    "Phone under 7 digits or missing name — skipped",
                  )}
                  items={check.invalid.map((x) => `${x.company || "—"} — ${x.phone || "—"}`)}
                />
                <Issue
                  tone="sky"
                  title={tr(
                    "أسماء قريبة من عملاء عندنا برقم تاني — هتتضاف، راجعها",
                    "Names close to existing leads with another number — will be added, check them",
                  )}
                  items={check.similar.map((x) => `${x.company} ≈ ${x.match}`)}
                />
                <p className="text-xs text-muted-foreground">
                  {tr(
                    "المقارنة مع العملاء اللي إنت شايفهم بس. السيستم نفسه بيرفض أي رقم متسجل حتى لو مش ظاهر لك.",
                    "Compared with the leads you can see. The server refuses any number already listed, even one you can't see.",
                  )}
                </p>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-semibold">{tr("المصدر", "Source")}</span>
                  <input
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    maxLength={80}
                    list="crm-import-sources"
                    className="h-10 w-full rounded-xl border bg-background px-3"
                  />
                  <datalist id="crm-import-sources">
                    {knownSources.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                  <span className="block text-xs text-muted-foreground">
                    {tr(
                      "بيبان في التقارير: أنهي شيت جاب عملاء.",
                      "Shown in reports: which list brought customers.",
                    )}
                  </span>
                </label>
                {canManage ? (
                  <div className="space-y-2 text-sm">
                    <span className="font-semibold">
                      {tr("يتوزعوا على مين؟", "Who gets them?")}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {staff.map((s) => {
                        const on = owners.includes(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setOwners((o) => (on ? o.filter((x) => x !== s.id) : [...o, s.id]))
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border py-1 pe-3 ps-1 text-sm",
                              on
                                ? "border-primary bg-primary text-primary-foreground"
                                : "hover:bg-muted",
                            )}
                          >
                            <Avatar name={s.name} className="size-6 text-[10px]" />
                            {s.name}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {owners.length === 0
                        ? tr(
                            "محدش = يفضلوا مش متوزعين وأي موظف يكلّم واحد ياخده.",
                            "Nobody = they stay unassigned; whoever calls one takes it.",
                          )
                        : owners.length === 1
                          ? tr("كلهم للموظف ده.", "All to this employee.")
                          : tr(
                              `بالدور على ${owners.length} موظفين (حوالي ${perOwner} لكل واحد).`,
                              `In turn between ${owners.length} employees (about ${perOwner} each).`,
                            )}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {tr("العملاء هيتسجلوا باسمك.", "The leads will be assigned to you.")}
                  </p>
                )}
                <p className="rounded-xl bg-muted/40 p-3 text-sm">
                  {tr("هيتبعت", "Sending")} <b>{num(rows.length)}</b>{" "}
                  {tr("صف — المتوقع يتضاف", "rows — expected to add")}{" "}
                  <b className="text-emerald-600">{num(check.ready)}</b>.
                </p>
              </div>
            )}

            {error && <p className="text-sm text-bad">{error}</p>}
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => (step === 1 ? onClose() : setStep((s) => (s - 1) as Step))}
                className="h-10 rounded-xl border px-4 text-sm font-semibold"
              >
                {step === 1 ? tr("إلغاء", "Cancel") : tr("رجوع", "Back")}
              </button>
              {step === 2 || step === 3 ? (
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => setStep((s) => (s + 1) as Step)}
                  className="h-10 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {tr("التالي", "Next")}
                </button>
              ) : step === 4 ? (
                <button
                  type="button"
                  disabled={!rows.length || Boolean(missing) || run.isPending}
                  onClick={() => {
                    setError("");
                    run.mutate();
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {run.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Upload className="size-4" aria-hidden />
                  )}
                  {tr("أكّد الاستيراد", "Confirm import")}
                </button>
              ) : null}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Issue({
  tone,
  title,
  items,
}: {
  tone: "amber" | "rose" | "sky";
  title: string;
  items: string[];
}) {
  if (!items.length) return null;
  const c = {
    amber:
      "border-amber-300/60 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200",
    rose: "border-rose-300/60 bg-rose-50 text-rose-900 dark:bg-rose-500/10 dark:text-rose-200",
    sky: "border-sky-300/60 bg-sky-50 text-sky-900 dark:bg-sky-500/10 dark:text-sky-200",
  }[tone];
  const I = tone === "rose" ? CircleX : AlertTriangle;
  return (
    <details className={cn("rounded-xl border p-3 text-sm", c)} open={items.length <= 5}>
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <I className="size-4 shrink-0" aria-hidden />
        {title} ({items.length})
      </summary>
      <ul className="mt-2 max-h-40 list-inside list-disc overflow-y-auto text-xs opacity-90">
        {items.slice(0, 200).map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </details>
  );
}

function Figure({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-xl border bg-card p-3 text-center">
      <p className={cn("text-2xl font-extrabold tabular-nums", tone)}>
        {value.toLocaleString("en-US")}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
