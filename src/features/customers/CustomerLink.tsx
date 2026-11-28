// A customer's name anywhere in the system opens the customer's own page (/customer?id=) — owner
// 2026-11-18. Plain text without an id, outside a router, or without the right to open customers.
// Lists that only carry the booking pass `reservation` instead: /customer?res= opens that booking's customer.
import type { ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

/** Same rights as the «العملاء» menu item. */
export const CUSTOMER_PAGE_RIGHTS = [
  "customers.view",
  "hotel_bookings.manage",
  "receipts.create",
  "finance.view",
] as const;

export function CustomerLink({
  id,
  reservation,
  name,
  children,
  className,
  newTab = false,
}: {
  id?: string | null | undefined;
  /** when the row has no customer id: the booking whose customer to open */
  reservation?: string | null | undefined;
  name?: string | null;
  children?: ReactNode;
  className?: string;
  newTab?: boolean;
}) {
  const { allows } = useAuth();
  const router = useRouter({ warn: false }) as unknown as object | null;
  const body = children ?? name ?? "";
  if (!router || !(id || reservation) || !CUSTOMER_PAGE_RIGHTS.some((r) => allows(r)))
    return <span className={className}>{body}</span>;
  return (
    <Link
      to={"/customer" as never}
      search={(id ? { id } : { res: reservation }) as never}
      {...(newTab ? { target: "_blank", rel: "noopener" } : {})}
      title="افتح صفحة العميل"
      className={cn("underline-offset-2 hover:text-primary hover:underline", className)}
      onClick={(e) => e.stopPropagation()}
    >
      {body}
    </Link>
  );
}
