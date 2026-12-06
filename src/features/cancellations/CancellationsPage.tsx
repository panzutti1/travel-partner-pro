// «الإلغاء» in the finance menu: cancelled bookings waiting for their money decision, and the ones done.
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { roomNoShowListQuery } from "@/features/manifest/api";
import { cancellationsQuery, overpaidQuery } from "./api";
import { OverpaidCard } from "./OverpaidCard";
import { RoomNoShowCard } from "./RoomNoShowCard";
import { CancellationCard } from "./CancellationCard";

export const CANCEL_PERMISSIONS = [
  "receipts.create",
  "transfer_requests.approve",
  "finance.view",
] as const;

export function CancellationsPage({ tab }: { tab: "pending" | "done" }) {
  const { allows } = useAuth();
  const can = CANCEL_PERMISSIONS.some((p) => allows(p));
  const pending = useQuery({ ...cancellationsQuery("pending"), enabled: can });
  const done = useQuery({ ...cancellationsQuery("done"), enabled: can && tab === "done" });
  const rooms = useQuery({ ...roomNoShowListQuery("pending"), enabled: can && tab === "pending" });
  const over = useQuery({ ...overpaidQuery(tab), enabled: can });
  if (!can) return <NoAccess what="الإلغاء" />;
  const q = tab === "done" ? done : pending;
  const tabs = [
    {
      key: "pending" as const,
      label: "مستني قرار",
      count:
        (pending.data?.length ?? 0) + (tab === "pending" ? (over.data?.length ?? 0) : 0) ||
        undefined,
    },
    { key: "done" as const, label: "اتقفلت", count: undefined },
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        title="الإلغاء"
        description="الحجز بيتلغي على طول من فريق الحجز، والفلوس بتستنى هنا: عدّل الغرامة واللي هياخده المورد لو محتاج، وقرر فلوس العميل تفضل رصيد ولا تترجعله، وبعدين «تمام». وهنا كمان الفلوس اللي رجعت للعميل لما حجز مدفوع قلّ."
      />
      <nav className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.key}
            to="/cancellations"
            search={t.key === "pending" ? {} : { tab: t.key }}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              tab === t.key ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted/50",
            )}
          >
            {t.label}
            {t.count ? <span className="ms-1 tabular-nums">({t.count})</span> : null}
          </Link>
        ))}
      </nav>
      {tab === "pending" && rooms.data && rooms.data.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-display text-base font-semibold">تسوية غرف (كشف الوصول)</h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {rooms.data.map((c) => (
              <RoomNoShowCard key={c.id} c={c} />
            ))}
          </div>
        </section>
      )}
      {over.data && over.data.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-display text-base font-semibold">
            فلوس رجعت للعميل من تعديل حجز — رصيد ولا يترد له؟
          </h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {over.data.map((o) => (
              <OverpaidCard key={o.id} o={o} />
            ))}
          </div>
        </section>
      )}
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="بنجيب الإلغاءات" />
      ) : q.data.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
          {tab === "pending" ? "مفيش إلغاءات مستنية قرار." : "لسه مفيش إلغاءات اتقفلت."}
        </p>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {q.data.map((c) => (
            <CancellationCard key={c.reservation_id} c={c} />
          ))}
        </div>
      )}
    </div>
  );
}
