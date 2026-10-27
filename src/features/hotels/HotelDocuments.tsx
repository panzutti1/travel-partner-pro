// Hotel documents (commercial register, tax card, contract): status, open, upload a new version.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileText, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading } from "@/components/app/ui";
import {
  HOTEL_DOC_ACCEPT,
  HOTEL_DOC_KINDS,
  REQUIRED_HOTEL_DOCS,
  hotelDocumentsQuery,
  hotelMissingDocumentsQuery,
  openHotelDocument,
  uploadHotelDocument,
  type HotelDocKind,
  type HotelDocument,
} from "@/features/master-data/api";
import { dateAr } from "@/features/operations/model";

/** Small banner for everyone: which required documents are missing (no file access needed). */
export function MissingDocumentsBanner({ hotelId }: { hotelId: string }) {
  const missing = useQuery(hotelMissingDocumentsQuery(hotelId));
  if (!missing.data || missing.data.length === 0) return null;
  return (
    <p className="flex items-start gap-2 rounded-md border border-bad/40 bg-bad/5 p-3 text-sm text-bad">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>
        مستندات ناقصة: {missing.data.map((k) => HOTEL_DOC_KINDS[k]).join("، ")}. لا يمكن إدخال أسعار
        التكلفة لهذا الفندق قبل رفعها.
      </span>
    </p>
  );
}

const size = (b: number) =>
  b > 1024 * 1024
    ? `${(b / 1024 / 1024).toFixed(1)} ميجا`
    : `${Math.max(1, Math.round(b / 1024))} ك.ب`;

export function HotelDocumentsPanel({ hotelId }: { hotelId: string }) {
  const { allows } = useAuth();
  const canUpload = allows("hotels.manage");
  const qc = useQueryClient();
  const docs = useQuery(hotelDocumentsQuery(hotelId));
  const [busyKind, setBusyKind] = useState<HotelDocKind | null>(null);
  const upload = useMutation({
    mutationFn: async (v: { kind: HotelDocKind; file: File }) => {
      setBusyKind(v.kind);
      await uploadHotelDocument(hotelId, v.kind, v.file);
    },
    onSuccess: () => {
      toast.success("تم رفع المستند");
      void qc.invalidateQueries({ queryKey: ["md", "hotel-documents", hotelId] });
      void qc.invalidateQueries({ queryKey: ["md", "hotel-missing-documents", hotelId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الرفع"),
    onSettled: () => setBusyKind(null),
  });
  const open = (d: HotelDocument) =>
    void openHotelDocument(d.storage_path).catch((e: unknown) =>
      toast.error(e instanceof Error ? e.message : "تعذر فتح الملف"),
    );
  if (docs.error) return <ErrorBox error={docs.error} />;
  if (!docs.data) return <Loading label="جارٍ التحميل" />;
  const kinds: HotelDocKind[] = [...REQUIRED_HOTEL_DOCS, "other"];
  return (
    <ul className="divide-y rounded-md border">
      {kinds.map((k) => {
        const versions = docs.data.filter((d) => d.kind === k);
        const current = versions[0];
        const required = k !== "other";
        return (
          <li key={k} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-medium">
                {current ? (
                  <CheckCircle2 className="size-4 text-good" />
                ) : required ? (
                  <AlertTriangle className="size-4 text-bad" />
                ) : (
                  <FileText className="size-4 text-muted-foreground" />
                )}
                {HOTEL_DOC_KINDS[k]}
                {required && !current && <span className="text-xs text-bad">(مطلوب)</span>}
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
                  · {size(current.size_bytes)} · {dateAr(current.created_at)}
                  {versions.length > 1 && (
                    <>
                      {" · "}
                      نسخ سابقة:{" "}
                      {versions.slice(1).map((v, i) => (
                        <button
                          key={v.id}
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => open(v)}
                        >
                          {i > 0 ? "، " : ""}
                          {dateAr(v.created_at)}
                        </button>
                      ))}
                    </>
                  )}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">لم يُرفع بعد.</p>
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
                    {busyKind === k ? "جارٍ الرفع…" : current ? "رفع نسخة جديدة" : "رفع"}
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
