// «معاينة على موقع B2B»: the site's own hotel page drawn from the SAVED data (corp_preview), published or not.
import { Suspense, lazy } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { corpPreviewQuery, photoUrl } from "./api";
import { todayCairo } from "./model";

const SitePreview = lazy(() => import("../../../corporate/src/Preview"));

export function PreviewDialog({ hotelId, onClose }: { hotelId: string; onClose: () => void }) {
  const q = useQuery(corpPreviewQuery(hotelId));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[1180px] overflow-y-auto p-0">
        <DialogHeader className="sticky top-0 z-10 border-b bg-background px-5 py-3">
          <DialogTitle className="text-base">
            معاينة صفحة الفندق على موقع الشركات (بآخر بيانات محفوظة)
          </DialogTitle>
        </DialogHeader>
        {q.isLoading && <p className="p-8 text-muted-foreground">بيحمّل…</p>}
        {q.isError && <p className="p-8 text-red-600">{(q.error as Error).message}</p>}
        {q.data && (
          <Suspense fallback={<p className="p-8 text-muted-foreground">بيحمّل…</p>}>
            <SitePreview hotel={q.data} today={todayCairo()} photo={photoUrl} />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  );
}
