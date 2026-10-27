// Cover photo shown on the hotel booking cards («حجز فنادق»).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { COVER_ACCEPT, hbKeys, uploadHotelCover } from "@/features/hotel-bookings/api";
import { HotelCover } from "@/features/hotel-bookings/HotelCatalog";

export function HotelCoverPanel({
  hotelId,
  name,
  coverPath,
  canManage,
}: {
  hotelId: string;
  name: string;
  coverPath: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const upload = useMutation({
    mutationFn: (file: File) => uploadHotelCover(hotelId, file),
    onSuccess: () => {
      toast.success("تم تحديث صورة الفندق");
      void qc.invalidateQueries({ queryKey: ["md", "accommodations"] });
      void qc.invalidateQueries({ queryKey: hbKeys.catalog });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر رفع الصورة"),
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <HotelCover path={coverPath} name={name} className="aspect-[16/10] w-56 rounded-lg border" />
      <div className="space-y-2 text-sm">
        <p className="text-muted-foreground">
          {coverPath
            ? "هذه الصورة تظهر لفريق الحجوزات في كروت «حجز فنادق»."
            : "لا توجد صورة بعد. أضف صورة واضحة للفندق لتظهر في كروت «حجز فنادق»."}
        </p>
        {canManage && (
          <label>
            <input
              type="file"
              accept={COVER_ACCEPT}
              className="sr-only"
              disabled={upload.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) upload.mutate(f);
              }}
            />
            <Button type="button" size="sm" variant="outline" asChild disabled={upload.isPending}>
              <span className="cursor-pointer">
                <ImageUp className="size-4" />
                {upload.isPending ? "جارٍ الرفع…" : coverPath ? "تغيير الصورة" : "رفع صورة"}
              </span>
            </Button>
            <span className="ms-2 text-xs text-muted-foreground">JPG / PNG / WEBP حتى 5 ميجا</span>
          </label>
        )}
      </div>
    </div>
  );
}
