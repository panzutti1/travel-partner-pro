// No customer papers while a price waits for the GM (owner 2026-11-28: «ما يقدرش يطلع فاوتشر ولا فاتورة … إلا لما
// المدير وافق»). The server refuses vouchers too; this stops quotes / statements of account on the page.
import type { ReactNode } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const rpc = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;

export const priceWaitingQuery = (ids: readonly string[]) =>
  queryOptions({
    queryKey: ["hb", "price-waiting", [...ids].sort()],
    queryFn: async () => {
      const r = await rpc("price_waiting_ids", { _ids: ids });
      if (r.error || !Array.isArray(r.data)) return [] as string[];
      return (r.data as unknown[]).map(String);
    },
    enabled: ids.length > 0,
  });

export function PriceWaitGate({
  ids,
  onClose,
  children,
}: {
  ids: readonly string[];
  onClose: () => void;
  children: ReactNode;
}) {
  const q = useQuery(priceWaitingQuery(ids));
  if (q.isLoading) return null;
  if (!q.data?.length) return <>{children}</>;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="flex items-center gap-1.5">
          <ShieldAlert className="size-5 text-warn" /> مستني موافقة المدير العام على السعر
        </DialogTitle>
        <DialogDescription className="text-sm">
          الفاوتشر وبيان الحساب وعرض السعر بيطلعوا بعد ما المدير العام يوافق على السعر الجديد. لو رفض،
          عدّل السعر أو إلغي الحجز من صفحة الحجز.
        </DialogDescription>
        <Button variant="outline" onClick={onClose}>
          تمام
        </Button>
      </DialogContent>
    </Dialog>
  );
}
