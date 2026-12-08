// «بوابة المورد» on the supplier page — and «بوابة العميل» on the customer page (`side`) (owner 2026-12-08): the links made for him (state, opens, revoke) and what he
// wrote on them (reply, status). A new link is made from «كشف الحساب PDF» → «إنشاء لينك».
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Eye, LoaderCircle, MessageSquare, Paperclip, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  portalCommentsQuery,
  portalFileUrl,
  portalLinksQuery,
  replyPortalComment,
  revokePortalLink,
  setPortalStatus,
  type PortalComment,
  type PortalLink,
} from "./api";
import { STATUS_WORD, type CommentStatus, type PortalSide } from "./model";

const when = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("ar-EG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
const STATE: Record<PortalLink["state"], { word: string; cls: string }> = {
  active: {
    word: "شغال",
    cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  },
  expired: { word: "انتهى", cls: "bg-muted text-muted-foreground" },
  revoked: { word: "اتلغى", cls: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200" },
};
const STATUS_CLS: Record<CommentStatus, string> = {
  new: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  review: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200",
  replied: "bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200",
  resolved: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200",
  closed: "bg-muted text-muted-foreground",
};
const SCOPE_WORD = { statement: "الكشف كله", booking: "حجز", payment: "دفعة" } as const;

export function PortalSection({ party, side = "supplier" }: { party: string; side?: PortalSide }) {
  const qc = useQueryClient();
  const who = side === "customer" ? "العميل" : "المورد";
  const links = useQuery(portalLinksQuery(party, side));
  const comments = useQuery(portalCommentsQuery(party, side));
  const revoke = useMutation({
    mutationFn: (id: string) => revokePortalLink(id, `اتلغى من صفحة ${who}`, side),
    onSuccess: () => {
      toast.success("اللينك وقف");
      void qc.invalidateQueries({ queryKey: ["supplier-portal"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الإلغاء"),
  });
  if (links.isLoading || comments.isLoading)
    return <LoaderCircle className="mx-auto size-5 animate-spin text-muted-foreground" />;
  if (links.isError)
    return <p className="text-sm text-destructive">{(links.error as Error).message}</p>;
  const list = links.data ?? [];
  const threads = comments.data ?? [];
  const open = threads.filter((t) => t.status === "new" || t.status === "review").length;

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">
        اللينك بيتعمل من «كشف الحساب PDF» ← «إنشاء لينك»، وبيوري {who} الكشف ده بالظبط. الإلغاء
        بيوقفه فورًا.
      </p>
      <div>
        <h4 className="mb-2 text-sm font-semibold">اللينكات ({list.length})</h4>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">لسه مفيش لينكات.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 text-start">اتعمل</th>
                  <th className="p-2 text-start">بواسطة</th>
                  <th className="p-2 text-start">العملة</th>
                  <th className="p-2 text-start">لحد</th>
                  <th className="p-2 text-start">الحالة</th>
                  <th className="p-2 text-start">فتحات</th>
                  <th className="p-2 text-start">ملاحظات مفتوحة</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {list.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="p-2">{when(l.created_at)}</td>
                    <td className="p-2">{l.created_by || "—"}</td>
                    <td className="p-2" dir="ltr">
                      {l.currency}
                    </td>
                    <td className="p-2">{when(l.expires_at)}</td>
                    <td className="p-2">
                      <span
                        className={cn("rounded-full px-2 py-0.5 text-xs", STATE[l.state].cls)}
                        title={l.revoke_reason ?? ""}
                      >
                        {STATE[l.state].word}
                      </span>
                    </td>
                    <td className="p-2">
                      <span
                        className="inline-flex items-center gap-1"
                        title={`آخر مرة: ${when(l.last_viewed_at)}`}
                      >
                        <Eye className="size-3.5" /> {l.views}
                      </span>
                    </td>
                    <td className="p-2">{l.open_comments || "—"}</td>
                    <td className="p-2 text-end">
                      {l.state === "active" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={revoke.isPending}
                          onClick={() => revoke.mutate(l.id)}
                        >
                          <Ban className="size-3.5" /> إلغاء
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <MessageSquare className="size-4" /> ملاحظات {who} ({threads.length})
          {open > 0 && <span className="text-amber-600">· {open} مفتوحة</span>}
        </h4>
        {threads.length === 0 ? (
          <p className="text-sm text-muted-foreground">{who} ما كتبش حاجة.</p>
        ) : (
          <div className="space-y-3">
            {threads.map((t) => (
              <Thread key={t.id} t={t} side={side} who={who} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Files({ files }: { files: PortalComment["files"] }) {
  if (!files?.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-2">
      {files.map((f) => (
        <button
          key={f.path ?? f.name}
          type="button"
          className="inline-flex items-center gap-1 text-xs text-primary underline"
          onClick={async () => {
            if (!f.path) return;
            try {
              window.open(await portalFileUrl(f.path), "_blank", "noopener");
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "تعذر فتح الملف");
            }
          }}
        >
          <Paperclip className="size-3" /> {f.name}
        </button>
      ))}
    </div>
  );
}

function Thread({ t, side, who }: { t: PortalComment; side: PortalSide; who: string }) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const done = () => void qc.invalidateQueries({ queryKey: ["supplier-portal"] });
  const reply = useMutation({
    mutationFn: () => replyPortalComment(t.id, body, side),
    onSuccess: () => {
      setBody("");
      toast.success(`الرد اتبعت — هيظهر ${who === "العميل" ? "للعميل" : "للمورد"} على اللينك`);
      done();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الرد"),
  });
  const status = useMutation({
    mutationFn: (s: CommentStatus) => setPortalStatus(t.id, s, side),
    onSuccess: done,
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر تغيير الحالة"),
  });
  return (
    <div className="rounded-xl border p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("rounded-full px-2 py-0.5", STATUS_CLS[t.status])}>
          {STATUS_WORD[t.status].ar}
        </span>
        <span className="text-muted-foreground">
          {SCOPE_WORD[t.scope]} {t.ref && <b dir="ltr">{t.ref}</b>}
        </span>
        <span className="text-muted-foreground">
          · {t.author_name || who} · {when(t.created_at)}
        </span>
        <select
          className="ms-auto rounded-md border bg-background px-2 py-1 text-xs"
          value={t.status}
          disabled={status.isPending}
          onChange={(e) => status.mutate(e.target.value as CommentStatus)}
        >
          {(Object.keys(STATUS_WORD) as CommentStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_WORD[s].ar}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{t.body}</p>
      <Files files={t.files} />
      {t.replies.length > 0 && (
        <div className="mt-3 space-y-2 border-s-2 ps-3">
          {t.replies.map((r) => (
            <div key={r.id} className="text-sm">
              <div className="text-xs text-muted-foreground">
                {r.author === "staff" ? "ردّنا" : r.author_name || who} · {when(r.created_at)}
              </div>
              <p className="whitespace-pre-wrap">{r.body}</p>
              <Files files={r.files} />
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-end gap-2">
        <Textarea
          rows={2}
          value={body}
          maxLength={2000}
          placeholder={`اكتب رد ${who === "العميل" ? "للعميل" : "للمورد"}…`}
          onChange={(e) => setBody(e.target.value)}
        />
        <Button disabled={!body.trim() || reply.isPending} onClick={() => reply.mutate()}>
          {reply.isPending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Send className="size-4" />
          )}
          رد
        </Button>
      </div>
    </div>
  );
}
