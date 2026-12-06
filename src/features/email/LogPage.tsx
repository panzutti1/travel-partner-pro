// «سجل الإيميلات»: every email prepared from the documents («إيميل» buttons) and opened in the employee's own
// mailbox (who, to whom, what was attached, Outlook / Gmail / mail program).
import { PartyLink } from "@/features/party-net/PartyLink";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CheckCircle2, Inbox, LoaderCircle, MailX, Paperclip, Search, Settings2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, PageHeader } from "@/components/app/ui";
import { cn } from "@/lib/utils";
import { logQuery } from "./api";
import { KIND_LABEL } from "./model";
import { EmailSettingsDialog } from "./EmailSettings";

type Tab = "" | "sent";
const TABS: [Tab, string][] = [
  ["", "الكل"],
  ["sent", "اتفتحت / اتبعتت"],
];

const when = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "";

export function LogPage() {
  const [tab, setTab] = useState<Tab>("");
  const [q, setQ] = useState("");
  const [settings, setSettings] = useState(false);
  const list = useQuery(logQuery(tab, q.trim()));
  const rows = list.data ?? [];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="سجل الإيميلات"
        description="كل إيميل اتجهّز للعملاء والموردين واتفتح في إيميل الموظف. الإيميل بيتعمل من زرار «إيميل» جنب كل مستند."
        actions={
          <Button variant="outline" onClick={() => setSettings(true)}>
            <Settings2 className="size-4" /> إعدادات الإيميل
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border bg-card p-1">
          {TABS.map(([k, label]) => (
            <button
              key={k || "all"}
              type="button"
              onClick={() => setTab(k)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm",
                tab === k ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground hover:bg-muted",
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
            placeholder="عميل، مورد، فندق، رقم حجز، إيميل…"
            className="h-9 pe-9"
          />
        </label>
      </div>
      {list.isLoading ? (
        <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> بيحمّل…
        </p>
      ) : list.isError ? (
        <ErrorBox error={list.error} />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          <Inbox className="mx-auto mb-2 size-8 opacity-50" />
          لسه مفيش إيميلات.
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const Icon = r.side === "supplier" ? Building2 : User;
            return (
              <li
                key={r.id}
                className={cn("rounded-xl border bg-card p-3 shadow-sm", r.status === "failed" && "border-bad/40")}
              >
                <div className="flex items-start gap-3">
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
                      <b className="text-sm">{KIND_LABEL[r.kind] ?? r.kind}</b>
                      <span className="text-sm">— <PartyLink id={r.party_id}>{r.hotel_name ?? r.party_name ?? "—"}</PartyLink></span>
                      {r.ref && (
                        <span dir="ltr" className="text-xs text-muted-foreground">
                          {r.ref}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-xs">{r.subject}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {r.status === "opened" ? (
                        <span className="text-good">
                          <CheckCircle2 className="me-1 inline size-3" />
                          اتفتح في {r.way === "gmail" ? "Gmail" : r.way === "outlook" ? "Outlook" : "إيميل"}{" "}
                          {r.sent_by_name ?? "الموظف"} {when(r.sent_at)}
                        </span>
                      ) : r.status === "sent" ? (
                        <span className="text-good">
                          <CheckCircle2 className="me-1 inline size-3" />
                          اتبعت {when(r.sent_at)}
                        </span>
                      ) : r.status === "failed" ? (
                        <span className="text-bad">
                          <MailX className="me-1 inline size-3" />
                          ما اتبعتش {when(r.created_at)}: {r.error}
                        </span>
                      ) : (
                        <span>بيتبعت…</span>
                      )}{" "}
                      · لـ <span dir="ltr">{r.to_emails.join(", ")}</span>
                      {r.sent_by_name ? ` · ${r.sent_by_name}` : ""}
                    </div>
                    {r.attachment_names.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {r.attachment_names.map((n) => (
                          <span
                            key={n}
                            dir="auto"
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground"
                          >
                            <Paperclip className="size-3" /> {n}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {settings && <EmailSettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}
