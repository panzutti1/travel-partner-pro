// A supplier's name anywhere in the system opens its page («الموردين» → profile) — owner 2026-11-16.
// Plain text when there is no id or the user can't open the suppliers page.
import type { ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

/** Same rights as the «الموردين» menu item. */
export const SUPPLIER_PAGE_RIGHTS = [
  "suppliers.view",
  "hotel_bookings.manage",
  "finance.view",
  "hotels.manage",
] as const;

export function SupplierLink({
  id,
  name,
  children,
  className,
  newTab = false,
}: {
  id: string | null | undefined;
  name?: string | null;
  children?: ReactNode;
  className?: string;
  /** open beside the current page (forms in progress stay as they are) */
  newTab?: boolean;
}) {
  const { allows } = useAuth();
  // outside a router (tests, sheets rendered off-screen for a PDF) the name stays plain text
  const router = useRouter({ warn: false }) as unknown as object | null;
  const body = children ?? name ?? "";
  if (!router || !id || !SUPPLIER_PAGE_RIGHTS.some((r) => allows(r)))
    return <span className={className}>{body}</span>;
  return (
    <Link
      to="/suppliers"
      search={{ id }}
      {...(newTab ? { target: "_blank", rel: "noopener" } : {})}
      title="افتح صفحة المورد"
      className={cn("underline-offset-2 hover:text-primary hover:underline", className)}
      onClick={(e) => e.stopPropagation()}
    >
      {body}
    </Link>
  );
}
