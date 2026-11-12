// «المستندات» in the booking file: the checklist of what the hotel/supplier needs (per traveller or
// per booking) with upload / view / replace, what came back from the supplier (visa, ticket,
// confirmation), and any other files.
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircle2,
  Circle,
  Eye,
  FileText,
  FolderOpen,
  ImageIcon,
  LoaderCircle,
  RefreshCw,
  Send,
  Stamp,
  Trash2,
  Upload,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { docUrl, removeDoc, uploadDoc, type BookingDocs, type DocFile, type DocItem } from "./api";

/** What the supplier sends back, by service kind. */
export const resultWord = (kind: string | null | undefined) =>
  kind === "visa"
    ? { label: "التأشيرة", upload: "ارفع التأشيرة" }
    : kind === "flight"
      ? { label: "التذكرة", upload: "ارفع التذكرة" }
      : { label: "تأكيد المورد", upload: "ارفع التأكيد / الفاوتشر" };

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,application/pdf";

async function openFile(f: Pick<DocFile, "path">) {
  try {
    window.open(await docUrl(f.path), "_blank", "noopener");
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "تعذر فتح الملف");
  }
}

function FileIcon({ mime }: { mime: string }) {
  return mime === "application/pdf" ? (
    <FileText className="size-4 shrink-0 text-bad" />
  ) : (
    <ImageIcon className="size-4 shrink-0 text-sky-600" />
  );
}

/** A hidden file input behind a button. */
function Pick({
  label,
  busy,
  onFile,
  variant = "outline",
  icon,
}: {
  label: string;
  busy: boolean;
  onFile: (f: File) => void;
  variant?: "outline" | "default" | "ghost";
  icon?: React.ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
      <Button
        type="button"
        size="sm"
        variant={variant}
        className="h-8"
        disabled={busy}
        onClick={() => ref.current?.click()}
      >
        {busy ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          (icon ?? <Upload className="size-4" />)
        )}
        {label}
      </Button>
    </>
  );
}

export function DocsBlock({
  id,
  docs,
  serviceKind,
  canEdit,
  onDone,
  onSend,
}: {
  id: string;
  docs: BookingDocs;
  serviceKind: string | null;
  canEdit: boolean;
  onDone: () => void;
  /** «ابعت الملف للمورد» (only while the supplier still has to answer) */
  onSend?: (() => void) | undefined;
}) {
  const [busy, setBusy] = useState("");
  const up = useMutation({
    mutationFn: async (a: { file: File; key: string; meta: Parameters<typeof uploadDoc>[2] }) => {
      setBusy(a.key);
      await uploadDoc(id, a.file, a.meta);
    },
    onSuccess: () => {
      toast.success("اترفع");
      onDone();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الرفع"),
    onSettled: () => setBusy(""),
  });
  const del = useMutation({
    mutationFn: removeDoc,
    onSuccess: onDone,
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الحذف"),
  });
  const fileOf = (it: DocItem) =>
    docs.files.find((f) => f.requirement_id === it.id && f.guest_no === it.guest_no);
  const results = docs.files.filter((f) => f.doc_kind === "result");
  const others = docs.files.filter((f) => f.doc_kind === "other");
  const rw = resultWord(serviceKind);

  // group the checklist by traveller (0 = once for the booking)
  const groups = new Map<number, { name: string; items: DocItem[] }>();
  for (const it of docs.items) {
    const g = groups.get(it.guest_no) ?? {
      name: it.guest_no ? it.guest_name : "للحجز كله",
      items: [],
    };
    g.items.push(it);
    groups.set(it.guest_no, g);
  }
  const pct = docs.need ? Math.round((docs.have / docs.need) * 100) : 100;

  return (
    <section className="rounded-lg border" aria-label="المستندات المطلوبة">
      <header className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-2.5">
        <h3 className="flex items-center gap-2 font-semibold">
          <FolderOpen className="size-4" /> المستندات
        </h3>
        {docs.need > 0 && (
          <div className="flex min-w-40 flex-1 items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/10">
              <div
                className={cn("h-full rounded-full", pct === 100 ? "bg-good" : "bg-primary")}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span
              className={cn(
                "text-xs tabular-nums",
                pct === 100 ? "text-good" : "text-muted-foreground",
              )}
            >
              {docs.have} من {docs.need}
            </span>
          </div>
        )}
        {onSend && (
          <Button type="button" size="sm" className="h-8" onClick={onSend}>
            <Send className="size-4" /> ابعت الملف للمورد
          </Button>
        )}
      </header>
      <div className="space-y-4 p-4">
        {docs.items.length > 0 && (
          <p className="text-xs text-muted-foreground">
            رفع المستندات مش إجباري — الحجز بيمشي ويتأكد من غيرها، ودي للمتابعة بس.
          </p>
        )}
        {docs.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            مفيش مستندات مطلوبة للخدمة دي (التعاقدات بتحددها في «موردو الخدمات»).
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {[...groups.entries()].map(([no, g]) => (
              <div key={no} className="rounded-lg border">
                <p className="flex items-center gap-2 border-b px-3 py-2 text-sm font-semibold">
                  <span className="grid size-6 place-items-center rounded-full bg-primary/10 text-xs text-primary tabular-nums">
                    {no || "★"}
                  </span>
                  {g.name}
                </p>
                <ul className="divide-y">
                  {g.items.map((it) => {
                    const f = fileOf(it);
                    const k = `${it.id}-${it.guest_no}`;
                    return (
                      <li key={k} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                        {f ? (
                          <CheckCircle2 className="size-4 shrink-0 text-good" />
                        ) : (
                          <Circle
                            className={cn(
                              "size-4 shrink-0",
                              it.required ? "text-warn" : "text-muted-foreground",
                            )}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          {it.label}
                          {!it.required && (
                            <span className="ms-1 text-xs text-muted-foreground">(اختياري)</span>
                          )}
                          {f && (
                            <button
                              type="button"
                              onClick={() => void openFile(f)}
                              className="flex max-w-full items-center gap-1 truncate text-xs text-primary hover:underline"
                            >
                              <FileIcon mime={f.mime} />{" "}
                              <span className="truncate">{f.file_name}</span>
                            </button>
                          )}
                        </span>
                        {f && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={`افتح ${it.label}`}
                            onClick={() => void openFile(f)}
                          >
                            <Eye className="size-4" />
                          </Button>
                        )}
                        {canEdit && (
                          <Pick
                            label={f ? "" : "ارفع"}
                            variant={f ? "ghost" : "outline"}
                            icon={f ? <RefreshCw className="size-4" /> : undefined}
                            busy={busy === k}
                            onFile={(file) =>
                              up.mutate({
                                file,
                                key: k,
                                meta: { requirement_id: it.id, guest_no: it.guest_no },
                              })
                            }
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-lg border border-dashed p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Stamp className="size-4 text-primary" />
            <span className="text-sm font-semibold">اللي وصل من المورد — {rw.label}</span>
            {canEdit && (
              <span className="ms-auto">
                <Pick
                  label={rw.upload}
                  busy={busy === "result"}
                  variant="default"
                  onFile={(file) =>
                    up.mutate({
                      file,
                      key: "result",
                      meta: { doc_kind: "result", label: rw.label },
                    })
                  }
                />
              </span>
            )}
          </div>
          {results.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              لسه موصلش.{" "}
              {serviceKind === "visa" || serviceKind === "flight"
                ? `الحجز مش هيتأكد غير لما ${rw.label} تترفع.`
                : ""}
            </p>
          ) : (
            <FileList files={results} canEdit={canEdit} onRemove={(x) => del.mutate(x)} />
          )}
        </div>

        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            {others.length > 0 && (
              <>
                <p className="mb-1 text-xs font-medium text-muted-foreground">ملفات تانية</p>
                <FileList files={others} canEdit={canEdit} onRemove={(x) => del.mutate(x)} />
              </>
            )}
          </div>
          {canEdit && (
            <Pick
              label="ملف تاني"
              busy={busy === "other"}
              variant="ghost"
              onFile={(file) =>
                up.mutate({ file, key: "other", meta: { doc_kind: "other", label: file.name } })
              }
            />
          )}
        </div>
      </div>
    </section>
  );
}

function FileList({
  files,
  canEdit,
  onRemove,
}: {
  files: DocFile[];
  canEdit: boolean;
  onRemove: (id: string) => void;
}) {
  return (
    <ul className="mt-2 space-y-1">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-2 text-sm">
          <FileIcon mime={f.mime} />
          <button
            type="button"
            className="min-w-0 truncate text-primary hover:underline"
            onClick={() => void openFile(f)}
          >
            {f.file_name || f.label}
          </button>
          <span className="shrink-0 text-xs text-muted-foreground">
            {f.via === "supplier" ? "من المورد" : (f.by ?? "")}
          </span>
          {canEdit && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="ms-auto size-7 text-muted-foreground hover:text-bad"
              aria-label="شيل الملف"
              onClick={() => onRemove(f.id)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
