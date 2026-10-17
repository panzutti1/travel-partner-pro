import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { rpc, select } from "./sb";

/** Read rows; `key` groups queries so actions can refresh them. */
export function useRows<T = any>(key: string, table: string, query = "select=*", enabled = true) {
  return useQuery({
    queryKey: [key, table, query],
    queryFn: () => select<T>(table, query),
    enabled,
  });
}

export function useRpcQuery<T = any>(key: string, fn: string, args: Record<string, unknown>, enabled = true) {
  return useQuery({
    queryKey: [key, fn, JSON.stringify(args)],
    queryFn: () => rpc<T>(fn, args),
    enabled,
  });
}

/** Run a server-side action, show the result, refresh the listed query groups. */
export function useAction<A extends Record<string, unknown>, R = unknown>(
  fn: string,
  opts: { success?: string; refresh?: string[]; onDone?: (r: R) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => rpc<R>(fn, args),
    onSuccess: (r) => {
      if (opts.success) toast.success(opts.success);
      (opts.refresh ?? []).forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      qc.invalidateQueries({ queryKey: ["notifications"] });
      opts.onDone?.(r);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
