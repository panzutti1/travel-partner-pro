// «العهدة» dialogs: ask for a custody, record a line (spent / given back), the GM's decision.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { sourcesQuery, trKeys } from "@/features/transfer-requests/api";
import { parseAmount } from "@/features/finance/model";
import {
  addCustodyItem,
  custodyKeys,
  decideCustody,
  requestCustody,
  uploadCustodyReceipt,
  type Custody,
} from "./api";
import { CATEGORY_LABEL, addDays, room, todayIso } from "./model";

function Shell({
  title,
  description,
  busy,
  error,
  submit,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: string | undefined;
  busy: boolean;
  error: string;
  submit: string;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          {error ? <p className="rounded-md bg-bad/10 p-2 text-sm text-bad">{error}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "جارٍ الحفظ…" : submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** «طلب عهدة»: goes to the GM like any transfer request, then finance pays it. */
export function CustodyRequestDialog({
  onClose,
  onSent,
}: {
  onClose: () => void;
  onSent?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const sources = useQuery(sourcesQuery);
  const [amount, setAmount] = useState("");
  const [purpose, setPurpose] = useState("");
  const [due, setDue] = useState(addDays(todayIso(), 7));
  const [via, setVia] = useState<"bank" | "cashbox">("cashbox");
  const [box, setBox] = useState("");
  const [bank, setBank] = useState("");
  const [account, setAccount] = useState("");
  const [error, setError] = useState("");
  const boxes = (sources.data ?? []).filter((a) => a.kind === "cashbox" && a.currency === "EGP");
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (!purpose.trim()) throw new Error("اكتب العهدة لإيه");
      if (via === "cashbox" && !box) throw new Error("اختار الخزنة اللي هتستلم منها");
      if (via === "bank" && !account.trim()) throw new Error("اكتب رقم حسابك أو محفظتك");
      return requestCustody({
        amount: v,
        purpose: purpose.trim(),
        dueOn: due,
        sourceKind: via,
        sourceAccount: via === "cashbox" ? box : null,
        payeeBank: via === "bank" ? bank.trim() : "",
        payeeAccount: via === "bank" ? account.trim() : "",
      });
    },
    onSuccess: (r) => {
      toast.success(`طلب العهدة ${r.ref} اتبعت — مستني موافقة المدير العام`);
      void qc.invalidateQueries({ queryKey: custodyKeys.all });
      void qc.invalidateQueries({ queryKey: trKeys.all });
      onSent?.();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإرسال"),
  });
  return (
    <Shell
      title="طلب عهدة"
      description="فلوس تاخدها تصرف منها على شغل الشركة وتسوّيها بالفواتير. الطلب بيروح للمدير العام، وبعدها الحسابات بتصرفه."
      busy={save.isPending}
      error={error}
      submit="ابعت الطلب"
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
      onClose={onClose}
    >
      <Field label="المبلغ (جنيه)">
        <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="العهدة لإيه">
        <Textarea rows={2} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="مثلًا: مأمورية الغردقة لاستلام وفد" />
      </Field>
      <Field label="هسوّيها قبل" hint="من النهارده لحد 6 شهور">
        <Input type="date" value={due} min={todayIso()} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Field label="هستلمها إزاي">
        <NativeSelect value={via} onChange={(e) => setVia(e.target.value as "bank" | "cashbox")}>
          <option value="cashbox">نقدي من خزنة</option>
          <option value="bank">تحويل على حسابي / محفظتي</option>
        </NativeSelect>
      </Field>
      {via === "cashbox" ? (
        <Field label="الخزنة">
          <NativeSelect value={box} onChange={(e) => setBox(e.target.value)}>
            <option value="">اختار…</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="البنك / المحفظة">
            <Input value={bank} onChange={(e) => setBank(e.target.value)} placeholder="فودافون كاش، إنستاباي…" />
          </Field>
          <Field label="رقم الحساب / المحفظة">
            <Input dir="ltr" value={account} onChange={(e) => setAccount(e.target.value)} />
          </Field>
        </div>
      )}
    </Shell>
  );
}

/** «صرفت» / «رجّعت»: a line the employee records; finance or the GM accepts it. */
export function CustodyItemDialog({
  c,
  kind,
  onClose,
}: {
  c: Custody;
  kind: "expense" | "return";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const sources = useQuery({ ...sourcesQuery, enabled: kind === "return" });
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayIso());
  const [category, setCategory] = useState("mission");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [noReceipt, setNoReceipt] = useState("");
  const [box, setBox] = useState("");
  const [error, setError] = useState("");
  const max = room(c);
  const boxes = (sources.data ?? []).filter((a) => a.currency === "EGP");
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (v > max + 0.004) throw new Error(`أكتر حاجة ${formatMoney(max, "EGP")} (الباقي بعد البنود اللي مستنية المراجعة)`);
      if (kind === "expense" && !description.trim()) throw new Error("اكتب صرفت على إيه");
      if (kind === "return" && !box) throw new Error("اختار الخزنة اللي رجّعت فيها الفلوس");
      const path = file ? await uploadCustodyReceipt(c.id, file) : "";
      await addCustodyItem({
        custody: c.id,
        kind,
        amount: v,
        date,
        category: kind === "expense" ? category : "",
        description: description.trim(),
        receiptPath: path,
        noReceiptReason: kind === "expense" && !file ? noReceipt.trim() : "",
        cashAccount: kind === "return" ? box : null,
      });
    },
    onSuccess: () => {
      toast.success("اتسجل — مستني مراجعة الحسابات");
      void qc.invalidateQueries({ queryKey: custodyKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Shell
      title={kind === "expense" ? `صرفت من العهدة ${c.ref}` : `رجّعت فلوس من العهدة ${c.ref}`}
      description={`تقدر تسجل لحد ${formatMoney(max, "EGP")}.`}
      busy={save.isPending}
      error={error}
      submit="سجّل"
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
      onClose={onClose}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="المبلغ (جنيه)">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="التاريخ">
          <Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {kind === "expense" ? (
        <>
          <Field label="النوع">
            <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="صرفت على إيه">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="مثلًا: تذاكر قطر للغردقة" />
          </Field>
          <Field label="صورة الفاتورة (اختياري)">
            <Input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          {!file && (
            <Field label="مفيش فاتورة؟ اكتب ليه (اختياري)">
              <Input value={noReceipt} onChange={(e) => setNoReceipt(e.target.value)} placeholder="مثلًا: تاكسي" />
            </Field>
          )}
        </>
      ) : (
        <>
          <Field label="رجّعتها فين">
            <NativeSelect value={box} onChange={(e) => setBox(e.target.value)}>
              <option value="">اختار…</option>
              {boxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="ملاحظة (اختياري)">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </>
      )}
    </Shell>
  );
}

/** The general manager's decision on a custody (extend / take it from the salary / carry it as an expense). */
export function CustodyDecideDialog({
  c,
  action,
  onClose,
}: {
  c: Custody;
  action: "extend" | "to_salary" | "write_off";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [due, setDue] = useState(addDays(todayIso(), 7));
  const [inst, setInst] = useState(String(c.left));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const title =
    action === "extend"
      ? `مدّ ميعاد العهدة ${c.ref}`
      : action === "to_salary"
        ? `اخصم باقي العهدة ${c.ref} من المرتب`
        : `شيل باقي العهدة ${c.ref} على الشركة`;
  const save = useMutation({
    mutationFn: async () => {
      if (note.trim().length < 3) throw new Error("اكتب السبب");
      const i = parseAmount(inst);
      if (action === "to_salary" && (i === null || i <= 0 || i > c.left))
        throw new Error("القسط الشهري لازم يكون أكبر من صفر ومش أكبر من الباقي");
      await decideCustody({
        custody: c.id,
        action,
        dueOn: action === "extend" ? due : null,
        installment: action === "to_salary" ? i : null,
        note: note.trim(),
      });
    },
    onSuccess: () => {
      toast.success("اتسجل القرار");
      void qc.invalidateQueries({ queryKey: custodyKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Shell
      title={title}
      description={
        action === "extend"
          ? undefined
          : action === "to_salary"
            ? `الباقي ${formatMoney(c.left, "EGP")} هيبقى سلفة على ${c.user_name ?? "الموظف"} وتتخصم من مرتبه على أقساط في «المرتبات».`
            : `الباقي ${formatMoney(c.left, "EGP")} هيتسجل مصروفات أخرى على الشركة، والموظف مش هيدفعه.`
      }
      busy={save.isPending}
      error={error}
      submit="سجّل القرار"
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
      onClose={onClose}
    >
      {action === "extend" && (
        <Field label="الميعاد الجديد">
          <Input type="date" value={due} min={todayIso()} onChange={(e) => setDue(e.target.value)} />
        </Field>
      )}
      {action === "to_salary" && (
        <Field label="القسط الشهري (جنيه)">
          <Input inputMode="decimal" value={inst} onChange={(e) => setInst(e.target.value)} />
        </Field>
      )}
      <Field label="السبب">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Shell>
  );
}
