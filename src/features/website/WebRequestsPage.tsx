// «طلبات الموقع»: booking requests sent from the B2B site. Whoever presses «استلمه» follows the request;
// «حوّله لحجز» opens «إنشاء حجز» filled from it (/new-booking?web=<id>) and the booking made there is
// linked back. A request is never a booking by itself, and nothing is deleted (rejected = with a reason).
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Hotel, MessageCircle, Package, Phone, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { MEAL_PLANS, type MealPlan } from "@/features/operations/model";
import { date, num } from "@/lib/format";
import { requestAct, webKeys, webRequestsQuery } from "./api";
import {
  EVENT_LABEL,
  OFFER_KIND_LABEL,
  STATUS_LABEL,
  requestSummary,
  waNumber,
  type WebRequest,
} from "./model";

type Tab = "" | "converted" | "rejected";
const TABS: [Tab, string][] = [
  ["", "مفتوحة"],
  ["converted", "اتحوّلت لحجز"],
  ["rejected", "اترفضت"],
];

export function WebRequestsPage() {
  const [tab, setTab] = useState<Tab>("");
  const q = useQuery(webRequestsQuery(tab));
  const counts = q.data?.counts ?? {};
  const n = (t: Tab) =>
    t === "" ? (counts["new"] ?? 0) + (counts["assigned"] ?? 0) : (counts[t] ?? 0);
  return (
    <>
      <PageHeader
        title="طلبات الموقع"
        description="طلبات الحجز اللي الشركات بعتتها من الموقع. استلم الطلب، كلّم الشركة، وحوّله لحجز من «إنشاء حجز»."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([t, label]) => (
          <button
            key={t || "open"}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm",
              tab === t ? "border-primary bg-primary/10 font-semibold" : "text-muted-foreground",
            )}
          >
            {label} <span className="tabular-nums">{n(t)}</span>
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="جارٍ التحميل" />
      ) : q.data.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tab === "" ? "مفيش طلبات مفتوحة دلوقتي." : "مفيش طلبات هنا."}
        </p>
      ) : (
        <div className="grid gap-3">
          {q.data.rows.map((r) => (
            <RequestCard key={r.id} r={r} />
          ))}
        </div>
      )}
    </>
  );
}

function RequestCard({ r }: { r: WebRequest }) {
  const qc = useQueryClient();
  const me = useAuth().profile?.id ?? "";
  const [dlg, setDlg] = useState<"reject" | "note" | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const act = useMutation({
    mutationFn: (v: { action: "assign" | "note" | "reject" | "reopen"; note?: string }) =>
      requestAct(r.id, v.action, v.note ?? ""),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: webKeys.all });
      setDlg(null);
      setText("");
    },
    onError: (e) => {
      const m = e instanceof Error ? e.message : "تعذر الحفظ";
      if (dlg) setError(m);
      else toast.error(m);
    },
  });
  const open = r.status === "new" || r.status === "assigned";
  const d = r.details;
  const q = r.quoted;
  const wa = `https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(
    `أهلاً ${r.contact_name}، بخصوص طلبك ${r.ref} على ${r.item_title}`,
  )}`;
  return (
    <div className="vx-card space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
          {r.kind === "hotel" ? <Hotel className="size-5" /> : <Package className="size-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{r.item_title}</p>
            {r.offer_kind && (
              <span className="text-xs text-muted-foreground">
                {OFFER_KIND_LABEL[r.offer_kind] ?? r.offer_kind}
              </span>
            )}
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs",
                r.status === "new" && "bg-gold/20 font-semibold",
                r.status === "assigned" && "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                r.status === "converted" &&
                  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                r.status === "rejected" && "bg-muted text-muted-foreground",
              )}
            >
              {STATUS_LABEL[r.status]}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums" dir="ltr">
              {r.ref}
            </span>
          </div>
          <p className="text-sm">
            {r.kind === "hotel" && d.check_in ? (
              <>
                {date(d.check_in)} ← {date(d.check_out)} ·{" "}
                {MEAL_PLANS[(d.meal_plan ?? "") as MealPlan] ?? d.meal_plan} ·{" "}
              </>
            ) : d.date ? (
              <>{date(d.date)} · </>
            ) : null}
            {requestSummary(r)}
          </p>
          <p className="text-sm text-muted-foreground">
            سعر B2B وقت الطلب:{" "}
            {q.on_request || q.total === null || q.total === undefined
              ? "عند الطلب"
              : `${num(q.total)} ${q.currency ?? ""}`}
            {q.children_on_request && " + الأطفال حسب سياسة الفندق"}
          </p>
          {d.notes && <p className="mt-1 rounded-md bg-muted/60 p-2 text-sm">«{d.notes}»</p>}
        </div>
        <div className="text-end text-xs text-muted-foreground">
          <p>
            {new Date(r.created_at).toLocaleString("ar-EG", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
          {r.assigned_name && (
            <p className="mt-1 flex items-center justify-end gap-1">
              <UserCheck className="size-3.5" /> {r.assigned_name}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border p-2 text-sm">
        <span className="flex items-center gap-1 font-medium">
          <Building2 className="size-4" /> {r.company_name}
        </span>
        <span>{r.contact_name}</span>
        <span dir="ltr" className="select-all tabular-nums">
          {r.phone}
        </span>
        {r.email && (
          <span dir="ltr" className="select-all">
            {r.email}
          </span>
        )}
        {r.party_name ? (
          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">
            عميل عندنا: <CustomerLink id={r.party_id} name={r.party_name} />
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            شركة جديدة
          </span>
        )}
        <span className="ms-auto flex gap-1">
          <Button asChild size="sm" variant="ghost">
            <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`}>
              <Phone className="size-4" /> اتصل
            </a>
          </Button>
          <Button asChild size="sm" variant="ghost">
            <a href={wa} target="_blank" rel="noreferrer">
              <MessageCircle className="size-4" /> واتساب
            </a>
          </Button>
        </span>
      </div>

      {r.status === "converted" && r.reservation_id && (
        <p className="text-sm">
          اتحوّل للحجز{" "}
          <Link
            to="/booking-stages"
            search={{ open: r.reservation_id } as never}
            className="font-semibold underline"
          >
            {r.reservation_ref}
          </Link>
        </p>
      )}
      {r.status === "rejected" && r.reject_reason && (
        <p className="text-sm text-muted-foreground">السبب: {r.reject_reason}</p>
      )}

      {r.events && r.events.length > 1 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">اللي حصل على الطلب ({r.events.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {r.events.map((e, i) => (
              <li key={i}>
                {new Date(e.at).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" })}{" "}
                — {EVENT_LABEL[e.event] ?? e.event}
                {e.by ? ` (${e.by})` : ""}
                {e.note ? `: ${e.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap gap-2">
        {open && r.assigned_to !== me && (
          <Button
            type="button"
            size="sm"
            variant={r.status === "new" ? "default" : "outline"}
            disabled={act.isPending}
            onClick={() => act.mutate({ action: "assign" })}
          >
            <UserCheck className="size-4" /> {r.status === "new" ? "استلمه" : "خده عندك"}
          </Button>
        )}
        {open && (
          <Button asChild size="sm" variant={r.assigned_to === me ? "default" : "outline"}>
            <Link to="/new-booking" search={{ web: r.id } as never}>
              حوّله لحجز
            </Link>
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={() => setDlg("note")}>
          ملاحظة
        </Button>
        {open && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-bad"
            onClick={() => setDlg("reject")}
          >
            ارفضه
          </Button>
        )}
        {r.status === "rejected" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={act.isPending}
            onClick={() => act.mutate({ action: "reopen" })}
          >
            افتحه تاني
          </Button>
        )}
      </div>

      <Dialog
        open={dlg !== null}
        onOpenChange={(v) => {
          if (!v) {
            setDlg(null);
            setError("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>
            {dlg === "reject" ? `ارفض الطلب ${r.ref}` : `ملاحظة على ${r.ref}`}
          </DialogTitle>
          <DialogDescription>
            {dlg === "reject"
              ? "اكتب السبب (مثلاً: مفيش أماكن، الشركة لغت). الطلب بيفضل محفوظ."
              : "بتتسجل في تاريخ الطلب."}
          </DialogDescription>
          <TextAreaField
            label={dlg === "reject" ? "السبب" : "الملاحظة"}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDlg(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              variant={dlg === "reject" ? "destructive" : "default"}
              disabled={act.isPending || !text.trim()}
              onClick={() => {
                setError("");
                act.mutate({ action: dlg === "reject" ? "reject" : "note", note: text });
              }}
            >
              {dlg === "reject" ? "ارفض" : "سجّل"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
