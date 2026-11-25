// «إيميل» on a customer / supplier page (owner 2026-11-25: «اخش على المورد او العميل … ابعت ايميل، يقول لي عايز
// تبعت ايه: كشف الحساب، او مطالبة بالمديونية كلها اللي على الشركة»). The statement (one per currency) and the
// payment request for the whole account are drawn off screen, ticked in the email window and sent together.
import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { LoaderCircle, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCompany } from "@/features/company/api";
import { nodeToPdf } from "@/features/documents/pdf";
import { partyBalancesQuery, statementQuery } from "@/features/finance/api";
import { todayCairo } from "@/features/finance/model";
import { statementDetailQuery } from "@/features/statements/api";
import { StatementPaper } from "@/features/statements/StatementPaper";
import { customerFileName, period } from "@/features/statements/customer-sheet";
import { pagesToPdf } from "@/features/vouchers/pdf";
import { collectionRequestQuery } from "@/features/collection-request/api";
import { CollectionRequestPaper } from "@/features/collection-request/CollectionRequestPaper";
import { groupDue, payBy, requestNumber } from "@/features/collection-request/model";
import { formatMoney } from "@/features/operations/model";
import { EmailComposer, type EmailAttachment } from "./EmailComposer";
import { dayText } from "./context";

const pageNodes = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(":scope > .vxs > div > [data-pdf-page]"));

export function PartyEmailButton({
  party,
  side,
  className,
}: {
  party: string;
  side: "customer" | "supplier";
  className?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={className}
        onClick={() => setOpen(true)}
        title={side === "customer" ? "ابعت كشف الحساب أو المطالبة على إيميله" : "ابعت كشف الحساب على إيميله"}
      >
        <Mail className="size-4" /> إيميل
      </Button>
      {open && <PartyEmail party={party} side={side} onClose={() => setOpen(false)} />}
    </>
  );
}

function PartyEmail({
  party,
  side,
  onClose,
}: {
  party: string;
  side: "customer" | "supplier";
  onClose: () => void;
}) {
  const company = useCompany();
  const today = todayCairo();
  const bal = useQuery({ ...partyBalancesQuery(party), retry: false });
  const currencies = [
    ...new Set(
      (side === "customer"
        ? (bal.data?.customer ?? []).map((x) => x.currency)
        : (bal.data?.supplier ?? []).map((x) => x.currency)) as string[],
    ),
  ].slice(0, 3);
  const all = { party, side, from: "", to: "" } as const;
  const details = useQueries({
    queries: currencies.map((currency) => ({ ...statementDetailQuery({ ...all, currency }), retry: false })),
  });
  const ledgers = useQueries({
    queries: currencies.map((currency) => ({ ...statementQuery({ ...all, currency }), retry: false })),
  });
  const req = useQuery({ ...collectionRequestQuery({ kind: side, party }), retry: false });
  const owed = (req.data?.groups ?? []).filter((g) => groupDue(g) > 0);
  const [sheets, setSheets] = useState<Record<string, HTMLDivElement | null>>({});
  const [collect, setCollect] = useState<HTMLDivElement | null>(null);

  const loading =
    bal.isLoading ||
    req.isLoading ||
    details.some((q) => q.isLoading) ||
    ledgers.some((q) => q.isLoading);
  if (loading)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-sm">
          <DialogTitle>إيميل</DialogTitle>
          <DialogDescription className="sr-only">تجهيز كشف الحساب</DialogDescription>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> بنجهّز كشف الحساب…
          </p>
        </DialogContent>
      </Dialog>
    );

  const ready = currencies
    .map((currency, i) => ({ currency, d: details[i]?.data, rows: ledgers[i]?.data }))
    .filter((x): x is { currency: string; d: NonNullable<typeof x.d>; rows: NonNullable<typeof x.rows> } =>
      Boolean(x.d && x.rows),
    );
  const files: EmailAttachment[] = ready.map(({ currency, d }) => ({
    name: customerFileName(d, today, "pdf"),
    doc: "statement",
    make: async () => {
      const n = sheets[currency];
      if (!n) throw new Error("كشف الحساب لسه بيتحمل — استنى ثانية وجرّب تاني");
      return pagesToPdf(pageNodes(n), { landscape: true });
    },
  }));
  if (req.data && owed.length)
    files.push({
      name: `Payment-Request-${requestNumber(req.data)}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-"),
      doc: "collection",
      make: () => {
        if (!collect) throw new Error("المطالبة لسه بتتحمل — استنى ثانية وجرّب تاني");
        return nodeToPdf(collect);
      },
    });
  const first = ready[0];

  return (
    <>
      <div aria-hidden style={{ position: "fixed", left: -30000, top: 0, pointerEvents: "none" }}>
        {ready.map(({ currency, d, rows }) => (
          <div
            key={currency}
            dir="ltr"
            ref={(n) => setSheets((s) => (s[currency] === n ? s : { ...s, [currency]: n }))}
          >
            <StatementPaper d={d} rows={rows} company={company} today={today} />
          </div>
        ))}
        {req.data && owed.length > 0 && (
          <div dir="ltr" className="vx-paper" style={{ width: 794 }} ref={setCollect}>
            <CollectionRequestPaper r={req.data} company={company} />
          </div>
        )}
      </div>
      <EmailComposer
        req={{
          kind: side === "customer" ? "statement" : "supplier_statement",
          partyId: party,
          docRef: req.data && owed.length ? requestNumber(req.data) : "",
          context: (lang) => {
            const p = first ? period(first.d, today) : null;
            return {
              period: p
                ? lang === "en"
                  ? `${dayText(p.from, "en")} – ${dayText(p.to, "en")}`
                  : `من ${dayText(p.from, "ar")} إلى ${dayText(p.to, "ar")}`
                : undefined,
              amount: owed.length ? owed.map((g) => formatMoney(groupDue(g), g.currency)).join(" + ") : undefined,
              dueDate: req.data ? dayText(payBy(req.data).date, lang) || undefined : undefined,
            };
          },
          attachments: files,
        }}
        onClose={onClose}
      />
    </>
  );
}
