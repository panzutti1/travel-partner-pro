import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { readRequest, type CollectionRequest } from "./model";

export type RequestScope =
  | { kind: "bookings"; ids: readonly string[] }
  | { kind: "customer"; party: string }
  | { kind: "supplier"; party: string };

export function collectionRequestQuery(scope: RequestScope) {
  return queryOptions({
    queryKey: [
      "hb",
      "collection-request",
      scope.kind,
      scope.kind === "bookings" ? scope.ids.join(",") : scope.party,
    ] as const,
    queryFn: async (): Promise<CollectionRequest> => {
      const r = await supabase.rpc("collection_request", {
        _party: (scope.kind === "bookings" ? null : scope.party) as unknown as string,
        _side: scope.kind === "supplier" ? "supplier" : "customer",
        _reservations: (scope.kind === "bookings" ? [...scope.ids] : null) as unknown as string[],
      });
      if (r.error) {
        const msg = r.error.message ?? "";
        throw new Error(
          /[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error as never, "تعذر تجهيز المطالبة."),
        );
      }
      return readRequest(r.data);
    },
    staleTime: 15_000,
  });
}
