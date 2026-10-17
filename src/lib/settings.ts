import { useQuery } from "@tanstack/react-query";
import { select } from "./sb";

export type CompanySettings = {
  id: number;
  company_name: string;
  legal_name: string;
  tax_id: string;
  commercial_registration: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  logo_url: string | null;
  base_currency: string;
  revenue_recognition: "on_confirmation" | "on_checkout";
  immediate_followup: boolean;
  invoice_footer: string;
};

export function useSettings() {
  return useQuery({
    queryKey: ["settings"],
    queryFn: () => select<CompanySettings>("company_settings", "select=*&id=eq.1").then((r) => r[0] ?? null),
    staleTime: 5 * 60 * 1000,
  });
}

/** Turn rows into a CSV download (Excel opens it directly). */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
