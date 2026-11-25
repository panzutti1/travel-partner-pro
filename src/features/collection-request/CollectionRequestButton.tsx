// «مطالبة تحصيل» beside the documents (a booking), on the customer page (the whole account) and the supplier page
// (what he owes us back): loads the amounts, previews the paper and sends it on WhatsApp.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/features/company/api";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { logCollection } from "@/features/receivables/api";
import { formatMoney } from "@/features/operations/model";
import { collectionRequestQuery, type RequestScope } from "./api";
import { CollectionRequestPaper } from "./CollectionRequestPaper";
import { groupDue, payBy, requestNumber, type CollectionRequest } from "./model";
import { dayText } from "@/features/email/context";

export function CollectionRequestButton({
  scope,
  className,
  size = "sm",
  email,
  onClose,
}: {
  scope: RequestScope;
  className?: string | undefined;
  size?: "sm" | "default";
  /** opened from «الإيميلات»: straight to the paper with the email open */
  email?: { draftId?: string | null | undefined; auto?: boolean | undefined } | undefined;
  onClose?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(!!email);
  const ok = scope.kind === "bookings" ? scope.ids.length > 0 : Boolean(scope.party);
  const q = useQuery({ ...collectionRequestQuery(scope), enabled: ok, retry: false });
  const owed = (q.data?.groups ?? []).filter((g) => groupDue(g) > 0);
  if (q.error) return null; // no right to it
  return (
    <>
      <Button
        type="button"
        size={size}
        variant="outline"
        className={className}
        disabled={!owed.length}
        title={
          owed.length
            ? ""
            : scope.kind === "supplier"
              ? "المورد مش عليه فلوس لينا"
              : "مفيش فلوس مستحقة"
        }
        onClick={() => setOpen(true)}
      >
        <HandCoins className="size-4" /> مطالبة تحصيل
      </Button>
      {open && q.data && (
        <RequestDialog
          r={q.data}
          email={email}
          onClose={() => {
            setOpen(false);
            onClose?.();
          }}
        />
      )}
    </>
  );
}

function RequestDialog({
  r,
  email,
  onClose,
}: {
  r: CollectionRequest;
  email?: { draftId?: string | null | undefined; auto?: boolean | undefined } | undefined;
  onClose: () => void;
}) {
  const company = useCompany();
  const phone = r.party.phone ?? "";
  const no = requestNumber(r);
  const amounts = r.groups
    .filter((g) => groupDue(g) > 0)
    .map((g) => formatMoney(groupDue(g), g.currency));
  const message = `${company.name}\nمطالبة تحصيل رقم ${no}\nالسادة / ${r.party.name}\nإجمالي المستحق: ${amounts.join(" + ")}\nمرفق التفاصيل، وشكرًا لتعاونكم.`;
  return (
    <PaperPreviewDialog
      title="مطالبة تحصيل"
      icon={<HandCoins className="size-5 text-primary" />}
      number={no}
      subtitle={
        <>
          {r.party.name}
          {phone ? (
            <>
              {" · "}
              <span dir="ltr">{phone}</span>
            </>
          ) : (
            " · مفيش رقم تليفون"
          )}
        </>
      }
      fileName={`Payment-Request-${no}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-")}
      message={message}
      phone={phone}
      onShared={() => {
        if (r.side === "customer")
          void logCollection({
            party: r.party.id,
            kind: "reminder",
            note: `مطالبة تحصيل ${no}: ${amounts.join(" + ")}`,
          }).catch(() => undefined);
      }}
      email={{
        kind: "collection",
        partyId: r.party.id,
        draftId: email?.draftId ?? null,
        docRef: no,
        auto: !!email?.auto,
        context: (lang) => ({
          party: r.party.name,
          amount: amounts.join(" + "),
          docNo: no,
          dueDate: dayText(payBy(r).date, lang) || undefined,
        }),
      }}
      onClose={onClose}
    >
      <CollectionRequestPaper r={r} company={company} />
    </PaperPreviewDialog>
  );
}
