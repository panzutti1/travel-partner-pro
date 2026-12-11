// «استيراد بيانات العملاء المحتملين» (owner 2026-11-21; five steps after the owner's reference 2026-12-11):
// 1 upload → 2 map the system fields to the sheet's columns (guessed from the titles) beside a live preview →
// 3 review: rows left out and why, numbers already listed, repeated in the file, close company names →
// 4 source + employees → 5 confirm, then the server's summary. The checks are a preview only: `crm_import`
// stays the judge (same phone = skipped, short phone = refused).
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
  rowProblems,
  sheetRows,
  sources as sourceList,
  type Lead,
  type SheetField,
} from "./model";
import { Avatar, useCrmText } from "./ui";

type Result = { added: number; skipped: number; bad: number; duplicates: string[] };
type Step = 1 | 2 | 3 | 4 | 5;

const FIELD_EN: Record<SheetField, string> = {
  company: "Company / person name",
  phone: "Phone",
  contact_name: "Contact name",
  contact_job: "Contact job",
  phone2: "Second phone",
  email: "Email",
  city: "City",
  address: "Address",
  interest: "Interested in",
  notes: "Notes",
  kind: "Type (company / authority / person)",
};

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
  const { tr, num, lang } = useCrmText();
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
  const dataRows = useMemo(
    () => table.slice(header + 1).filter((r) => r.some((c) => (c ?? "").trim())).length,
    [table, header],
  );
  const rows = useMemo(
    () => (table.length ? sheetRows(table, header, cols) : []),
    [table, header, cols],
  );
  const check = useMemo(() => checkImport(rows, known), [rows, known]);
  const problems = useMemo(
    () => (table.length ? rowProblems(table, header, cols) : []),
    [table, header, cols],
  );
  const knownSources = useMemo(() => sourceList(known), [known]);
  const label = (k: SheetField) =>
    lang === "en" ? FIELD_EN[k] : (SHEET_FIELDS.find(([f]) => f === k)?.[1] ?? k);
  const missing = !cols.includes("company")
    ? label("company")
    : !cols.includes("phone")
      ? label("phone")
      : "";
  const perOwner = owners.length ? Math.ceil(check.ready / owners.length) : 0;
  const reasonText = {
    no_name: tr("مفيش اسم", "No name"),
    no_phone: tr("مفيش رقم", "No phone"),
    short_phone: tr("الرقم أقل من 7 أرقام", "Phone under 7 digits"),
  } as const;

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

  /** system field → sheet column (each column used once) */
  const mapField = (field: SheetField, col: number) =>
    setCols((c) => c.map((x, j) => (j === col ? field : x === field ? "" : x)));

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
    [3, tr("معاينة البيانات", "Review data")],
    [4, tr("توزيع على الموظفين", "Assign")],
    [5, tr("إتمام الاستيراد", "Confirm")],
  ];
  const nextLabel: Partial<Record<Step, string>> = {
    2: tr("التالي: معاينة البيانات", "Next: review data"),
    3: tr("التالي: التوزيع", "Next: assign"),
    4: tr("التالي: إتمام الاستيراد", "Next: confirm"),
  };
  const canNext =
    step === 2 ? !missing && rows.length > 0 : step === 3 ? check.ready > 0 : step === 4;

  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <FileSpreadsheet className="size-5 text-primary" aria-hidden />
            {tr("استيراد بيانات العملاء المحتملين", "Import leads")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "أي شيت Excel أو CSV. الأرقام المتسجلة قبل كده بتتساب زي ما هي.",
              "Any Excel or CSV sheet. Numbers already in the list are left as they are.",
            )}
          </DialogDescription>
        </DialogHeader>

        <ol className="flex items-center gap-1 rounded-2xl border bg-card px-3 py-2.5 text-xs sm:text-sm">
          {steps.map(([n, l], i) => {
            const done = result ? true : step > n;
            const on = !result && step === n;
            return (
              <li key={n} className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : done
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : "bg-card text-muted-foreground",
                  )}
                >
                  {done ? <CheckCircle2 className="size-4" aria-hidden /> : n}
                </span>
                <span
                  className={cn(
                    "hidden truncate font-semibold md:inline",
                    on ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {l}
                </span>
                {i < steps.length - 1 && <span className="mx-1 h-px flex-1 bg-border" />}
              </li>
            );
          })}
        </ol>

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
                  {result.duplicates.map((x) => (
                    <li key={x}>{x}</li>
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
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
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
                    "flex min-h-[240px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition",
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
                    {tr("استيراد من Excel أو CSV", "Import from Excel or CSV")}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {tr("اسحب الملف هنا أو اختار من جهازك", "Drop the file here or choose it")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    XLSX, CSV — {tr("لحد 5000 صف", "up to 5,000 rows")}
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
                        "عمود لاسم الشركة أو العميل (مطلوب)",
                        "A company or person name column (required)",
                      ),
                      tr(
                        "عمود لرقم التليفون — 7 أرقام على الأقل (مطلوب)",
                        "A phone column — 7+ digits (required)",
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
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <section className="rounded-2xl border bg-card">
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                    <h3 className="font-bold">{tr("مطابقة الأعمدة", "Column mapping")}</h3>
                    <label className="flex items-center gap-2 text-xs">
                      <span className="text-muted-foreground">
                        {tr("صف العناوين:", "Header row:")}
                      </span>
                      <NativeSelect
                        className="h-8 w-auto max-w-56"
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
                              60,
                            )}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                  </header>
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 border-b bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground">
                    <span>{tr("حقل في النظام", "System field")}</span>
                    <span>{tr("العمود في الملف", "Sheet column")}</span>
                  </div>
                  <ul className="divide-y">
                    {SHEET_FIELDS.map(([k]) => {
                      const at = cols.indexOf(k);
                      const req = k === "company" || k === "phone";
                      return (
                        <li
                          key={k}
                          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 px-4 py-2"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-sm">
                            {at >= 0 ? (
                              <CheckCircle2
                                className="size-4 shrink-0 text-emerald-600"
                                aria-hidden
                              />
                            ) : (
                              <span
                                className={cn(
                                  "size-4 shrink-0 rounded-full border-2",
                                  req ? "border-rose-400" : "border-border",
                                )}
                              />
                            )}
                            <span className="truncate">
                              {label(k)}
                              {req && <span className="text-rose-600"> *</span>}
                            </span>
                          </span>
                          <NativeSelect
                            className={cn(
                              "h-9",
                              at >= 0 &&
                                "border-emerald-500/50 bg-emerald-50/40 dark:bg-emerald-500/5",
                            )}
                            value={at}
                            onChange={(e) => {
                              const j = Number(e.target.value);
                              if (j >= 0) mapField(k, j);
                              else setCols((c) => c.map((x) => (x === k ? "" : x)));
                            }}
                          >
                            <option value={-1}>{tr("— مش موجود —", "— Not in file —")}</option>
                            {head.map((h, j) => (
                              <option key={j} value={j}>
                                {h || `${tr("عمود", "Column")} ${j + 1}`}
                              </option>
                            ))}
                          </NativeSelect>
                        </li>
                      );
                    })}
                  </ul>
                </section>
                <section className="rounded-2xl border bg-card">
                  <header className="border-b px-4 py-3">
                    <h3 className="font-bold">{tr("معاينة البيانات", "Data preview")}</h3>
                    <p className="text-xs text-muted-foreground">
                      {tr(
                        `${num(Math.min(6, rows.length))} سجلات من أصل ${num(dataRows)}`,
                        `${num(Math.min(6, rows.length))} of ${num(dataRows)} rows`,
                      )}{" "}
                      · <span dir="ltr">{file}</span>
                    </p>
                  </header>
                  {missing ? (
                    <p className="p-4 text-sm text-rose-600">
                      {tr(
                        `حدد عمود «${missing}» عشان تظهر المعاينة.`,
                        `Choose the «${missing}» column to see the preview.`,
                      )}
                    </p>
                  ) : (
                    <ul className="divide-y">
                      {rows.slice(0, 6).map((r, i) => (
                        <li key={i} className="px-4 py-2.5">
                          <div className="truncate text-sm font-semibold">{r["company"]}</div>
                          <div className="flex gap-2 truncate text-xs text-muted-foreground">
                            <span dir="ltr">{r["phone"]}</span>
                            {r["contact_name"] && <span>· {r["contact_name"]}</span>}
                            {r["city"] && <span>· {r["city"]}</span>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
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
                    label={tr("صفوف مرفوضة", "Rejected rows")}
                    value={problems.length}
                    tone="text-rose-600"
                  />
                </div>
                <Issue
                  tone="rose"
                  title={tr("صفوف مش هتتضاف", "Rows that won't be added")}
                  items={problems.map(
                    (x) =>
                      `${tr("صف", "Row")} ${x.row}: ${x.company || "—"} — ${x.phone || "—"} · ${reasonText[x.reason]}`,
                  )}
                />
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
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block space-y-1.5 rounded-2xl border bg-card p-4 text-sm">
                  <span className="font-bold">{tr("المصدر", "Source")}</span>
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
                <div className="space-y-2 rounded-2xl border bg-card p-4 text-sm">
                  <span className="font-bold">{tr("يتوزعوا على مين؟", "Who gets them?")}</span>
                  {canManage ? (
                    <>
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
                    </>
                  ) : (
                    <p className="text-muted-foreground">
                      {tr("العملاء هيتسجلوا باسمك.", "The leads will be assigned to you.")}
                    </p>
                  )}
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="rounded-2xl border bg-card p-4">
                <h3 className="mb-3 font-bold">
                  {tr("ملخص قبل الاستيراد", "Summary before import")}
                </h3>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <Line k={tr("الملف", "File")} v={file} />
                  <Line k={tr("صفوف في الملف", "Rows in file")} v={num(dataRows)} />
                  <Line k={tr("هيتبعتوا", "Rows sent")} v={num(rows.length)} />
                  <Line k={tr("المتوقع يتضاف", "Expected to add")} v={num(check.ready)} strong />
                  <Line k={tr("المصدر", "Source")} v={source || "—"} />
                  <Line
                    k={tr("التوزيع", "Assignment")}
                    v={
                      !canManage
                        ? tr("باسمك", "To you")
                        : owners.length === 0
                          ? tr("مش متوزعين", "Unassigned")
                          : owners.map((o) => staff.find((s) => s.id === o)?.name ?? "").join("، ")
                    }
                  />
                </dl>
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
              {step >= 2 && step <= 4 ? (
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => setStep((s) => (s + 1) as Step)}
                  className="h-10 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {nextLabel[step]}
                </button>
              ) : step === 5 ? (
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

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/40 px-3 py-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd
        className={cn(
          "min-w-0 truncate text-end",
          strong ? "text-lg font-extrabold text-emerald-600" : "font-semibold",
        )}
      >
        {v}
      </dd>
    </div>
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
