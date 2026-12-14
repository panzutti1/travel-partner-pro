// «طلبات النشر»: listings the website admin («لوكيشن أدمن») wrote with a cost and a sell price. The general manager
// sees both, the margin, and either approves (it goes live on alocation.com.eg at once), edits the sell price and
// approves, or rejects with a reason. The cost is never touched here — only the sell price can be edited.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { dbErrorMessage } from "@/features/master-data/model";
import { date, num } from "@/lib/format";

type Opt = {
  name: string;
  per: "person" | "booking";
  transport?: boolean;
  prices: Record<string, number>;
};
type Row = {
  id: string;
  kind: "hotel" | "service" | "offer";
  slug: string | null;
  published: boolean;
  review_status: "draft" | "submitted" | "approved" | "returned";
  review_note: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  title: string;
  content: { title?: string; description?: string; photos?: string[] } | null;
  hotel: { name: string; city: string | null } | null;
  service: {
    section: "day_trip" | "experience";
    currency: string;
    options: Opt[];
    extras: { name: string; price: number; per: string }[];
    schedule: { start_times?: string[] };
    cost: { options?: Record<string, number>[]; extras?: (number | null)[] };
    supplier_name: string;
  } | null;
  missing: string[];
};
type List = { pending: Row[]; recent: Row[] };

const rpc = supabase as unknown as {
  rpc: (
    fn: string,
    a?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};
async function call<T>(fn: string, a?: Record<string, unknown>): Promise<T> {
  const r = await rpc.rpc(fn, a);
  if (r.error) {
    const m = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(m) ? m : dbErrorMessage(r.error, "تعذر تنفيذ العملية."));
  }
  return r.data as T;
}

const KEY = ["web", "listing-review"] as const;
const LABEL: Record<string, string> = {
  adult: "فرد كبير",
  child: "طفل",
  infant: "رضيع",
  group: "الحجز كله",
};
const SECTION: Record<string, string> = { day_trip: "رحلة يوم", experience: "تجربة" };

export function ListingReviewPage() {
  const q = useQuery({ queryKey: KEY, queryFn: () => call<List>("web_c_review_list") });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data ?? { pending: [], recent: [] };
  return (
    <>
      <PageHeader
        title="طلبات النشر"
        description="الليستنجات اللي أدمن الموقع كتب لها التكلفة والبيع. وافق فتظهر على الموقع فورًا، أو عدّل سعر البيع، أو ارفض بسبب."
      />
      {!d.pending.length ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
          مفيش طلبات نشر مستنية.
        </p>
      ) : (
        <ul className="space-y-4">
          {d.pending.map((r) => (
            <li key={r.id}>
              <PendingCard row={r} />
            </li>
          ))}
        </ul>
      )}
      {d.recent.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 font-semibold">آخر القرارات</h2>
          <ul className="divide-y rounded-xl border">
            {d.recent.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
              >
                <span className="font-medium">{r.content?.title || r.title}</span>
                <span className={cn(r.review_status === "approved" ? "text-good" : "text-bad")}>
                  {r.review_status === "approved"
                    ? r.published
                      ? "منشور"
                      : "اتوافق عليه"
                    : "مرفوض"}
                  {r.reviewed_at ? ` · ${date(r.reviewed_at)}` : ""}
                </span>
                {r.review_note && (
                  <span className="w-full text-xs text-muted-foreground">{r.review_note}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function PendingCard({ row }: { row: Row }) {
  const qc = useQueryClient();
  const sv = row.service;
  // editable sell prices, keyed "optionIndex:priceKey"
  const [sell, setSell] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    sv?.options.forEach((opt, i) =>
      Object.entries(opt.prices).forEach(([k, v]) => (o[`${i}:${k}`] = String(v))),
    );
    return o;
  });
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  const edited =
    sv?.options.some((opt, i) =>
      Object.entries(opt.prices).some(([k, v]) => Number(sell[`${i}:${k}`]) !== v),
    ) ?? false;
  const badPrice =
    sv?.options.some((opt, i) =>
      Object.keys(opt.prices).some((k) => !(Number(sell[`${i}:${k}`]) > 0)),
    ) ?? false;
  const optionsPayload = () =>
    sv!.options.map((opt, i) => ({
      name: opt.name,
      per: opt.per,
      transport: !!opt.transport,
      prices: Object.fromEntries(
        Object.keys(opt.prices).map((k) => [k, Number(sell[`${i}:${k}`])]),
      ),
    }));

  const done = () => {
    qc.invalidateQueries({ queryKey: KEY });
    setRejecting(false);
  };
  const approve = useMutation({
    mutationFn: () =>
      call("web_c_review_act", {
        _listing: row.id,
        _action: "approve",
        _note: edited ? "عدّل المدير سعر البيع" : "",
        ...(sv && edited ? { _options: optionsPayload() } : {}),
      }),
    onSuccess: () => {
      toast.success("اتوافق عليه وظهر على الموقع");
      done();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const reject = useMutation({
    mutationFn: () =>
      call("web_c_review_act", { _listing: row.id, _action: "reject", _note: note.trim() }),
    onSuccess: () => {
      toast.success("اترفض ورجع للأدمن");
      done();
    },
    onError: (e: Error) => setErr(e.message),
  });

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold">{row.content?.title || row.title}</h3>
          <p className="text-sm text-muted-foreground">
            {sv
              ? `${SECTION[sv.section]} · المورد: ${sv.supplier_name}`
              : `فندق: ${row.hotel?.name ?? ""}`}
            {row.submitted_at ? ` · اتبعت ${date(row.submitted_at)}` : ""}
          </p>
        </div>
        {row.slug && (
          <span dir="ltr" className="text-xs text-muted-foreground">
            /{row.slug}
          </span>
        )}
      </div>
      {row.content?.description && (
        <p className="line-clamp-3 text-sm text-muted-foreground">{row.content.description}</p>
      )}

      {sv && (
        <div className="space-y-3">
          {sv.options.map((opt, i) => (
            <div key={i} className="rounded-lg border">
              <p className="border-b bg-muted/40 px-3 py-1.5 text-sm font-semibold">
                {opt.name || `اختيار ${i + 1}`}{" "}
                <span className="font-normal text-muted-foreground">
                  · {opt.per === "booking" ? "للحجز كله" : "للفرد"}
                </span>
              </p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="p-2 text-start">البند</th>
                    <th className="p-2 text-start">التكلفة</th>
                    <th className="p-2 text-start">البيع</th>
                    <th className="p-2 text-start">الهامش</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(opt.prices).map((k) => {
                    const cost = sv.cost.options?.[i]?.[k];
                    const s = Number(sell[`${i}:${k}`]);
                    const margin = cost != null && Number.isFinite(s) ? s - cost : null;
                    return (
                      <tr key={k} className="border-t">
                        <td className="p-2">{LABEL[k] ?? k}</td>
                        <td className="p-2 tabular-nums">{cost == null ? "—" : num(cost)}</td>
                        <td className="p-2">
                          <Input
                            dir="ltr"
                            type="number"
                            min={0}
                            className="h-8 w-28"
                            aria-label={`سعر بيع ${LABEL[k]}`}
                            value={sell[`${i}:${k}`] ?? ""}
                            onChange={(e) => setSell({ ...sell, [`${i}:${k}`]: e.target.value })}
                          />
                        </td>
                        <td
                          className={cn(
                            "p-2 tabular-nums",
                            margin != null && margin <= 0 && "font-semibold text-bad",
                          )}
                        >
                          {margin == null
                            ? "—"
                            : `${num(margin)}${cost ? ` (${Math.round((margin / (cost || 1)) * 100)}%)` : ""}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
          {sv.extras.length > 0 && (
            <div className="rounded-lg border p-3 text-sm">
              <p className="mb-1 font-semibold">الإضافات</p>
              <ul className="space-y-0.5">
                {sv.extras.map((e, i) => (
                  <li key={i} className="flex justify-between">
                    <span>
                      {e.name}{" "}
                      <span className="text-muted-foreground">
                        ({e.per === "booking" ? "على الحجز" : "على الفرد"})
                      </span>
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      تكلفة {sv.cost.extras?.[i] != null ? num(sv.cost.extras[i]!) : "—"} · بيع{" "}
                      {num(e.price)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!!sv.schedule.start_times?.length && (
            <p className="text-sm text-muted-foreground">
              مواعيد البدء: <span dir="ltr">{sv.schedule.start_times.join("، ")}</span>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            العملة: {sv.currency}. تقدر تعدّل سعر البيع فقط — التكلفة بتفضل زي ما كتبها الأدمن.
          </p>
        </div>
      )}
      {row.missing.length > 0 && (
        <p className="rounded-lg bg-warn/10 p-2 text-sm text-warn">
          ناقص قبل النشر: {row.missing.join("، ")}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => approve.mutate()}
          disabled={approve.isPending || badPrice || row.missing.length > 0}
        >
          <Check className="size-4" />
          {edited ? "عدّل ووافق" : "موافق"}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setErr("");
            setRejecting(true);
          }}
        >
          <X className="size-4" />
          رفض
        </Button>
      </div>

      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogContent>
          <DialogTitle>رفض «{row.content?.title || row.title}»</DialogTitle>
          <DialogDescription>هيرجع للأدمن مع السبب عشان يعدّل ويبعته تاني.</DialogDescription>
          <TextAreaField label="السبب" value={note} onChange={(e) => setNote(e.target.value)} />
          <FormError message={err} />
          <Button onClick={() => reject.mutate()} disabled={reject.isPending || !note.trim()}>
            تأكيد الرفض
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
