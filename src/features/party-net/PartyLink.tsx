// A party's name where the row doesn't say whether it is a customer or a supplier (journal / ledger lines,
// documents) — owner 2026-11-28. /customer?party= looks the party up and opens its customer page, or
// «الموردين» for a supplier-only party. Plain text without an id, outside a router, or without either right.
import type { ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { CUSTOMER_PAGE_RIGHTS } from "@/features/customers/CustomerLink";
import { SUPPLIER_PAGE_RIGHTS } from "@/features/suppliers/SupplierLink";

export function PartyLink({
  id,
  name,
  children,
  className,
}: {
  id: string | null | undefined;
  name?: string | null;
  children?: ReactNode;
  className?: string;
}) {
  const { allows } = useAuth();
  const router = useRouter({ warn: false }) as unknown as object | null;
  const body = children ?? name ?? "";
  const can = [...CUSTOMER_PAGE_RIGHTS, ...SUPPLIER_PAGE_RIGHTS].some((r) => allows(r));
  if (!router || !id || !can) return <span className={className}>{body}</span>;
  return (
    <Link
      to={"/customer" as never}
      search={{ party: id } as never}
      title="افتح صفحة العميل / المورد"
      className={cn("underline-offset-2 hover:text-primary hover:underline", className)}
      onClick={(e) => e.stopPropagation()}
    >
      {body}
    </Link>
  );
}
