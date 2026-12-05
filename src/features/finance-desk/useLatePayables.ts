// The supplier payables with the owner's late rule (2026-12-05): late from the service day, or from the open
// transfer request's «آخر ميعاد للتحويل». Used wherever «متأخر» is counted outside «مستحقات الدفع».
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { openRequestsQuery } from "@/features/transfer-requests/api";
import { payablesQuery } from "./api";
import { withLateRule } from "./model";

export function useLatePayables(enabled: boolean) {
  const raw = useQuery({ ...payablesQuery, enabled });
  const open = useQuery({
    ...openRequestsQuery((raw.data ?? []).map((r) => r.reservation_id)),
    enabled: enabled && Boolean(raw.data?.length),
  });
  const data = useMemo(
    () => (raw.data ? withLateRule(raw.data, open.data) : undefined),
    [raw.data, open.data],
  );
  return { data, error: raw.error };
}
