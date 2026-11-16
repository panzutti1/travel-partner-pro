// «ورق المورد» (owner 2026-11-16): commercial register, tax card, contract and other papers for any
// supplier — all optional. Private bucket `party-documents` at {party_id}/{kind}/<uuid>.<ext>;
// a new upload of a kind becomes the current one, older ones stay as history.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading } from "@/components/app/ui";
import { HOTEL_DOC_ACCEPT, checkHotelFile } from "@/features/master-data/api";
import { dateAr } from "@/features/operations/model";

export const PARTY_DOC_KINDS = {
  commercial_register: "السجل التجاري",
  tax_card: "البطاقة الضريبية",
  contract: "العقد",
  other: "مستند آخر",
} as const;
export type PartyDocKind = keyof typeof PARTY_DOC_KINDS;
const KINDS = Object.keys(PARTY_DOC_KINDS) as PartyDocKind[];

type PartyDoc = {
  id: string;
  kind: PartyDocKind;
  storage_path: string;
  file_name: string;
  size_bytes: number;
  created_at: string;
};

export const partyDocsQuery = (party: string) => ({
  queryKey: ["suppliers", "docs", party] as const,
  queryFn: async (): Promise<PartyDoc[]> => {
    const r = await supabase
      .from("party_documents")
      .select("id,kind,storage_path,file_name,size_bytes,created_at")
      .eq("party_id", party)
      .order("created_at", { ascending: false });
    if (r.error) throw new Error("تعذر تحميل ورق المورد.");
    return r.data as PartyDoc[];
  },
});

/** Upload one paper (PDF or picture, ≤ 10 MB). Also used by «إضافة مورد». */
export async function uploadPartyDocument(party: string, kind: PartyDocKind, file: File) {
  const bad = checkHotelFile(file);
  if (bad) throw new Error(bad);
  const ext = (file.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${party}/${kind}/${crypto.randomUUID()}.${ext || "bin"}`;
  const up = await supabase.storage
    .from("party-documents")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع ${PARTY_DOC_KINDS[kind]}: ${up.error.message}`);
  const r = await supabase.from("party_documents").insert({
    party_id: party,
    kind,
    storage_path: path,
    file_name: file.name.slice(0, 200),
    mime_type: file.type,
    size_bytes: file.size,
  });
  if (r.error) throw new Error(`تعذر حفظ ${PARTY_DOC_KINDS[kind]}.`);
}

async function openDoc(path: string) {
  const r = await supabase.storage.from("party-documents").createSignedUrl(path, 120);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف.");
  window.open(r.data.signedUrl, "_blank", "noopener");
}

const size = (b: number) =>
  b > 1024 * 1024
    ? `${(b / 1024 / 1024).toFixed(1)} ميجا`
    : `${Math.max(1, Math.round(b / 1024))} ك.ب`;

export function PartyDocumentsPanel({ party, canUpload }: { party: string; canUpload: boolean }) {
  const qc = useQueryClient();
  const docs = useQuery(partyDocsQuery(party));
  const [busy, setBusy] = useState<PartyDocKind | null>(null);
  const upload = useMutation({
    mutationFn: async (v: { kind: PartyDocKind; file: File }) => {
      setBusy(v.kind);
      await uploadPartyDocument(party, v.kind, v.file);
    },
    onSuccess: () => {
      toast.success("اترفع");
      void qc.invalidateQueries({ queryKey: ["suppliers", "docs", party] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الرفع"),
    onSettled: () => setBusy(null),
  });
  const open = (d: PartyDoc) =>
    void openDoc(d.storage_path).catch((e: unknown) =>
      toast.error(e instanceof Error ? e.message : "تعذر فتح الملف"),
    );
  if (docs.error) return <ErrorBox error={docs.error} />;
  if (!docs.data) return <Loading label="جارٍ التحميل" />;
  return (
    <ul className="divide-y rounded-xl border">
      {KINDS.map((k) => {
        const versions = docs.data.filter((d) => d.kind === k);
        const current = versions[0];
        return (
          <li key={k} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-medium">
                {current ? (
                  <CheckCircle2 className="size-4 text-good" />
                ) : (
                  <FileText className="size-4 text-muted-foreground" />
                )}
                {PARTY_DOC_KINDS[k]}
                <span className="text-xs font-normal text-muted-foreground">(اختياري)</span>
              </p>
              {current ? (
                <p className="truncate text-xs text-muted-foreground">
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => open(current)}
                  >
                    {current.file_name}
                  </button>{" "}
                  · {size(current.size_bytes)} · {dateAr(current.created_at.slice(0, 10))}
                  {versions.length > 1 && (
                    <>
                      {" · "}نسخ قديمة:{" "}
                      {versions.slice(1).map((v, i) => (
                        <button
                          key={v.id}
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => open(v)}
                        >
                          {i > 0 ? "، " : ""}
                          {dateAr(v.created_at.slice(0, 10))}
                        </button>
                      ))}
                    </>
                  )}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">مااترفعش.</p>
              )}
            </div>
            {canUpload && (
              <label>
                <input
                  type="file"
                  accept={HOTEL_DOC_ACCEPT}
                  className="sr-only"
                  disabled={upload.isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) upload.mutate({ kind: k, file });
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  asChild
                  disabled={upload.isPending}
                >
                  <span className="cursor-pointer">
                    <Upload className="size-4" />
                    {busy === k ? "بيترفع…" : current ? "نسخة جديدة" : "ارفع"}
                  </span>
                </Button>
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
}
