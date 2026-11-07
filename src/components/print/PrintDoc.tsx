import type { ReactNode } from "react";
import { useSettings } from "@/lib/settings";
import { LogoMark } from "@/components/brand/Logo";
import { ErrorBox, Loading } from "@/components/app/ui";

/** One A4 sheet with the company's letterhead and footer. */
export function PrintDoc({
  title,
  number,
  meta,
  children,
  watermark,
}: {
  title: string;
  number?: string;
  meta?: [string, ReactNode][];
  children: ReactNode;
  watermark?: string | undefined;
}) {
  const s = useSettings();
  const co = s.data;
  return (
    <article className="vx-paper relative mx-auto min-h-[297mm] w-full max-w-[210mm] bg-white px-[16mm] py-[14mm] text-[13px] leading-relaxed text-neutral-900 shadow-sm print:min-h-0 print:max-w-none print:px-0 print:py-0 print:shadow-none">
      {watermark && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          aria-hidden
        >
          <span className="rotate-[-24deg] text-[64px] font-bold tracking-wide text-red-600/10">
            {watermark}
          </span>
        </div>
      )}
      <header className="flex items-start justify-between gap-6 border-b border-neutral-300 pb-5">
        <div className="flex items-start gap-3">
          {co?.logo_url ? (
            <img src={co.logo_url} alt="" className="h-14 w-auto max-w-[44mm] object-contain" />
          ) : (
            <LogoMark size={48} />
          )}
          <div>
            <div className="text-[17px] font-semibold">{co?.company_name || "Valley X"}</div>
            {co?.legal_name && co.legal_name !== co.company_name && (
              <div className="text-neutral-600">{co.legal_name}</div>
            )}
            <div className="mt-1 space-y-0.5 text-[11.5px] text-neutral-600">
              {co?.address && <div className="whitespace-pre-line">{co.address}</div>}
              <div>{[co?.phone, co?.email, co?.website].filter(Boolean).join(" · ")}</div>
              <div>
                {[
                  co?.tax_id && `Tax reg. ${co.tax_id}`,
                  co?.commercial_registration && `C.R. ${co.commercial_registration}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
          </div>
        </div>
        <div className="text-right">
          <h1 className="text-[22px] font-semibold uppercase tracking-wide text-[#0E6B73]">
            {title}
          </h1>
          {number && <div className="tabular mt-0.5 font-medium">{number}</div>}
          {meta && (
            <dl className="mt-2 space-y-0.5 text-[12px]">
              {meta.map(([k, v]) => (
                <div key={k} className="flex justify-end gap-2">
                  <dt className="text-neutral-500">{k}</dt>
                  <dd className="tabular">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </header>
      <div className="relative pt-6">{children}</div>
      <footer className="mt-10 border-t border-neutral-200 pt-3 text-[11px] text-neutral-500">
        {co?.invoice_footer && <p className="mb-2 whitespace-pre-line">{co.invoice_footer}</p>}
        <p>Powered by Valley X</p>
      </footer>
    </article>
  );
}

export function PrintState({
  loading,
  error,
  missing,
}: {
  loading: boolean;
  error: unknown;
  missing: boolean;
}) {
  if (loading) return <Loading label="Preparing the document" />;
  if (error)
    return (
      <div className="mx-auto max-w-[210mm] px-4">
        <ErrorBox error={error} />
      </div>
    );
  if (missing)
    return (
      <div className="mx-auto max-w-[210mm] px-4">
        <ErrorBox error={new Error("This document doesn't exist, or your role can't see it.")} />
      </div>
    );
  return null;
}

/** "Bill to" / "Party" block. */
export function Party({
  label,
  name,
  lines,
}: {
  label: string;
  name: string;
  lines: (string | null | undefined)[];
}) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 font-semibold">{name}</div>
      {lines.filter(Boolean).map((l, i) => (
        <div key={i} className="whitespace-pre-line text-neutral-700">
          {l}
        </div>
      ))}
    </div>
  );
}

export function PrintTable({
  head,
  rows,
  foot,
}: {
  head: { label: string; right?: boolean }[];
  rows: ReactNode[][];
  foot?: ReactNode;
}) {
  return (
    <table className="tabular w-full border-collapse text-[12.5px]">
      <thead>
        <tr className="border-y border-neutral-300 bg-neutral-50 text-left text-[11px] uppercase tracking-wide text-neutral-600">
          {head.map((h) => (
            <th key={h.label} className={`px-2 py-2 font-medium ${h.right ? "text-right" : ""}`}>
              {h.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-neutral-200 align-top">
            {r.map((c, j) => (
              <td key={j} className={`px-2 py-2 ${head[j]?.right ? "text-right" : ""}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {foot}
    </table>
  );
}

export function Totals({ rows }: { rows: { k: string; v: string; strong?: boolean }[] }) {
  return (
    <div className="mt-4 flex justify-end">
      <dl className="tabular w-[80mm] space-y-1 text-[13px]">
        {rows.map((r) => (
          <div
            key={r.k}
            className={`flex justify-between gap-4 ${r.strong ? "border-t border-neutral-400 pt-1.5 text-[15px] font-semibold" : ""}`}
          >
            <dt className={r.strong ? "" : "text-neutral-600"}>{r.k}</dt>
            <dd>{r.v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
