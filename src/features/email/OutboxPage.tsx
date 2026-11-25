// «الإيميلات»: everything the system prepared by itself (a new booking, a confirmed voucher, a payment, a
// cancellation, a request to the supplier, a reminder…) waits here for an employee to open, check and send.
// «افتح وابعت» opens the very document window with the email ready; nothing leaves without a click.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  BellOff,
  Building2,
  CheckCircle2,
  Inbox,
  LoaderCircle,
  Mail,
  MailX,
  Search,
  Settings2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox, PageHeader } from "@/components/app/ui";
import { cn } from "@/lib/utils";
import { detailQuery, type BookingDetail } from "@/features/hotel-bookings/api";
import { DocumentDialog } from "@/features/documents/DocumentDialog";
import { GroupDocDialog } from "@/features/documents/GroupDocDialog";
import { VoucherDialog } from "@/features/vouchers/VoucherDialog";
import { SupplierPackDialog } from "@/features/booking-docs/SupplierPackDialog";
import { readDocs } from "@/features/booking-docs/api";
import { CollectionRequestButton } from "@/features/collection-request/CollectionRequestButton";
import { formatMoney } from "@/features/operations/model";
import { dismissEmail, emailKeys, outboxQuery, setPartyOff, type OutboxRow } from "./api";
import { EmailComposer } from "./EmailComposer";
import { bookingContext } from "./context";
import { KIND_LABEL } from "./model";
import { EmailSettingsDialog } from "./EmailSettings";

type Tab = "" | "sent" | "dismissed" | "all";
const TABS: [Tab, string][] = [
  ["", "مستنية إرسال"],
  ["sent", "اتبعتت"],
  ["dismissed", "اتلغت"],
  ["all", "الكل"],
];

const when = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("ar-EG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

export function OutboxPage() {
  const [tab, setTab] = useState<Tab>("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<OutboxRow | null>(null);
  const [dropping, setDropping] = useState<OutboxRow | null>(null);
  const [settings, setSettings] = useState(false);
  const list = useQuery(outboxQuery(tab, q.trim()));
  const rows = list.data ?? [];
  const counts = useMemo(
    () => ({
      customer: rows.filter((r) => r.side === "customer").length,
      supplier: rows.filter((r) => r.side === "supplier").length,
      noEmail: rows.filter((r) => r.status !== "sent" && r.recipients.length === 0).length,
    }),
    [rows],
  );

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="الإيميلات"
        description="السيستم بيجهّز الإيميل لوحده مع كل حدث — راجعه ودوس «افتح وابعت». مفيش إيميل بيطلع من غير ما حد يدوس."
        actions={
          <Button variant="outline" onClick={() => setSettings(true)}>
            <Settings2 className="size-4" /> الإعدادات
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border bg-card p-1">
          {TABS.map(([k, label]) => (
            <button
              key={k || "open"}
              type="button"
              onClick={() => setTab(k)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm",
                tab === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="relative ms-auto block w-full sm:w-72">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="عميل، مورد، رقم حجز، إيميل…"
            className="h-9 pe-9"
          />
        </label>
      </div>

      {tab === "" && rows.length > 0 && (
        <p className="mb-3 text-sm text-muted-foreground">
          {rows.length} إيميل مستني: {counts.customer} للعملاء · {counts.supplier} للموردين
          {counts.noEmail > 0 && (
            <span className="text-amber-700"> · {counts.noEmail} من غير إيميل متسجل (هتكتبه وتحفظه وانت بتبعت)</span>
          )}
        </p>
      )}

      {list.isLoading ? (
        <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> بيحمّل…
        </p>
      ) : list.isError ? (
        <ErrorBox error={list.error} />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          <Inbox className="mx-auto mb-2 size-8 opacity-50" />
          {tab === "" ? "مفيش إيميلات مستنية — كله اتبعت." : "مفيش حاجة هنا."}
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <OutboxCard
              key={r.id}
              r={r}
              onOpen={() => setOpen(r)}
              onDrop={() => setDropping(r)}
            />
          ))}
        </ul>
      )}

      {open && <DraftOpener row={open} onClose={() => setOpen(null)} />}
      {dropping && <DropDialog row={dropping} onClose={() => setDropping(null)} />}
      {settings && <EmailSettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}

function OutboxCard({ r, onOpen, onDrop }: { r: OutboxRow; onOpen: () => void; onDrop: () => void }) {
  const waiting = r.status === "draft" || r.status === "failed";
  const Icon = r.side === "supplier" ? Building2 : User;
  return (
    <li
      className={cn(
        "rounded-xl border bg-card p-3 shadow-sm",
        r.status === "failed" && "border-bad/40",
      )}
    >
      <div className="flex flex-wrap items-start gap-3">
        <span
          className={cn(
            "mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg",
            r.side === "supplier" ? "bg-amber-500/12 text-amber-700" : "bg-primary/10 text-primary",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <b className="text-sm">{KIND_LABEL[r.kind]}</b>
            <span className="text-sm">— {r.party_name ?? "—"}</span>
            {r.ref && (
              <span dir="ltr" className="text-xs text-muted-foreground">
                {r.ref}
              </span>
            )}
            {r.receiver && r.receiver !== r.party_name && (
              <span className="text-xs text-muted-foreground">· مستلم الخدمة: {r.receiver}</span>
            )}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {r.status === "sent" ? (
              <span className="text-good">
                <CheckCircle2 className="me-1 inline size-3" />
                اتبعت {when(r.sent_at)} لـ <span dir="ltr">{r.to_emails.join(", ")}</span>
                {r.sent_by_name ? ` · ${r.sent_by_name}` : ""}
              </span>
            ) : r.status === "dismissed" ? (
              <span>
                اتلغى {when(r.dismissed_at)}
                {r.dismiss_note ? ` · ${r.dismiss_note}` : ""}
              </span>
            ) : (
              <>
                {r.reason}
                {r.reason ? " · " : ""}
                {when(r.created_at)}
                {r.amount != null && r.currency ? ` · ${formatMoney(r.amount, r.currency)}` : ""}
                {" · "}
                {r.recipients.length ? (
                  <span dir="ltr">{r.recipients.map((x) => x.email).join(", ")}</span>
                ) : (
                  <span className="text-amber-700">
                    <AlertTriangle className="me-1 inline size-3" />
                    مفيش إيميل متسجل
                  </span>
                )}
              </>
            )}
          </div>
          {r.status === "sent" && r.subject && <div className="mt-1 truncate text-xs">{r.subject}</div>}
          {r.status === "failed" && r.error && (
            <div className="mt-1 text-xs text-bad">
              <MailX className="me-1 inline size-3" />
              ما اتبعتش: {r.error}
            </div>
          )}
        </div>
        {waiting && (
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="ghost" onClick={onDrop}>
              مش هبعته
            </Button>
            <Button size="sm" onClick={onOpen}>
              <Mail className="size-4" /> {r.status === "failed" ? "جرّب تاني" : "افتح وابعت"}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

/** Opens the document window of this email with the email form already open. */
function DraftOpener({ row, onClose }: { row: OutboxRow; onClose: () => void }) {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: emailKeys.all });
    onClose();
  };
  const needsBooking = !!row.reservation_id && !["collection", "statement", "supplier_statement"].includes(row.kind);
  const detail = useQuery({ ...detailQuery(row.reservation_id ?? ""), enabled: needsBooking });
  const intent = { draftId: row.id, docRef: row.doc_ref, auto: true };

  if (row.kind === "statement" || row.kind === "supplier_statement") {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md">
          <DialogTitle>{KIND_LABEL[row.kind]} — {row.party_name}</DialogTitle>
          <DialogDescription>
            كشف الحساب بيتعمل من صفحته (الفترة والعملة). افتحه، اختار «كشف الحساب PDF» ثم «إيميل» — الإيميل
            ده هيتقفل لوحده لما يتبعت.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              رجوع
            </Button>
            <Button asChild>
              <Link
                to="/balances"
                search={{ side: row.side === "supplier" ? "supplier" : "customer", party: row.party_id ?? "" }}
              >
                افتح كشف الحساب
              </Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }
  if (row.kind === "collection" && row.party_id) {
    return (
      <CollectionRequestButton
        scope={{ kind: "customer", party: row.party_id }}
        className="hidden"
        email={{ draftId: row.id, auto: true }}
        onClose={done}
      />
    );
  }
  if (needsBooking && !detail.data) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-sm">
          <DialogTitle>{KIND_LABEL[row.kind]}</DialogTitle>
          <DialogDescription className="sr-only">تحميل الحجز</DialogDescription>
          {detail.isError ? (
            <ErrorBox error={detail.error} />
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> بيجهّز الحجز…
            </p>
          )}
        </DialogContent>
      </Dialog>
    );
  }
  const b = detail.data as BookingDetail | undefined;
  const members = b?.group?.members ?? [];
  switch (row.kind) {
    case "invoice":
    case "invoice_update":
    case "payment":
    case "cancellation":
    case "quote":
      if (!b) break;
      // the whole booking in one statement when services were booked together
      if (members.length > 1 && row.kind !== "cancellation")
        return (
          <GroupDocDialog
            ids={members.map((m) => m.reservation_id)}
            kind={row.kind === "quote" ? "quote" : "invoice"}
            email={{ ...intent, kind: row.kind }}
            onClose={done}
          />
        );
      return (
        <DocumentDialog
          b={b}
          doc={{ kind: row.kind === "quote" ? "quote" : "invoice" }}
          email={{ ...intent, kind: row.kind }}
          onClose={done}
        />
      );
    case "receipt": {
      if (!b) break;
      const pay = b.payments.find((p) => row.doc_ref.split(",").includes(p.ref));
      return (
        <DocumentDialog
          b={b}
          doc={pay ? { kind: "receipt", payment: pay } : { kind: "invoice" }}
          email={{ ...intent, kind: pay ? "receipt" : "payment" }}
          onClose={done}
        />
      );
    }
    case "voucher":
      if (!row.reservation_id) break;
      return <VoucherDialog reservationId={row.reservation_id} email={intent} onClose={done} />;
    case "supplier_request":
    case "supplier_amendment":
      if (!b) break;
      return (
        <SupplierPackDialog
          b={b}
          docs={readDocs(b.docs) ?? { people: [], items: [], need: 0, have: 0, files: [] }}
          email={{ kind: row.kind, draftId: row.id, auto: true }}
          onClose={done}
        />
      );
  }
  // no paper to attach: the supplier's cancellation, payment advices, refunds
  return (
    <EmailComposer
      req={{
        kind: row.kind,
        reservationId: row.reservation_id,
        partyId: row.party_id,
        draftId: row.id,
        docRef: row.doc_ref,
        context: (lang) => ({
          ...(b ? bookingContext(b)(lang) : {}),
          dueDate: undefined,
          docNo: row.doc_ref || undefined,
          amount: row.amount != null && row.currency ? formatMoney(row.amount, row.currency) : undefined,
        }),
        attachment: null,
      }}
      onClose={done}
    />
  );
}

function DropDialog({ row, onClose }: { row: OutboxRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      if (off && row.party_id) await setPartyOff(row.party_id, true, note);
      else await dismissEmail(row.id, note);
      toast.success(off ? `${row.party_name} مش هيوصله إيميلات تاني` : "الإيميل اتشال");
      void qc.invalidateQueries({ queryKey: emailKeys.all });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>مش هتبعت الإيميل ده؟</DialogTitle>
        <DialogDescription>
          {KIND_LABEL[row.kind]} — {row.party_name}
          {row.ref ? ` · ${row.ref}` : ""}
        </DialogDescription>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="ليه؟ (اختياري) — مثلاً اتبعت على الواتساب"
          rows={3}
        />
        {row.party_id && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-[var(--primary)]"
              checked={off}
              onChange={(e) => setOff(e.target.checked)}
            />
            <span>
              <BellOff className="me-1 inline size-4 text-amber-700" />
              {row.party_name} مش عايز إيميلات خالص — متجهّزلوش إيميلات تاني
            </span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            رجوع
          </Button>
          <Button variant="destructive" onClick={() => void go()} disabled={busy}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            شيله
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
