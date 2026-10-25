import { createFileRoute, Navigate, Outlet, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Printer } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Loading } from "@/components/app/ui";
import { Button } from "@/components/ui/button";

// Printable documents (invoices, receipts, vouchers, statements). Signed-in only, without the app shell,
// laid out on an A4 sheet. "Print" opens the browser dialog, where "Save as PDF" gives a PDF to send.
export const Route = createFileRoute("/print")({
  ssr: false,
  component: PrintLayout,
});

function PrintLayout() {
  return <Navigate to="/workspace" replace />;
  /* Retained legacy documents are unavailable pending their phase.
  const { ready, session } = useAuth();
  const router = useRouter();
  if (!ready) return <Loading label="Preparing the document" />;
  if (!session) return <Navigate to="/login" replace />;
  return (
    <div className="min-h-screen bg-muted/60 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-4 print:hidden">
        <Button variant="ghost" size="sm" onClick={() => router.history.back()}>
          <ArrowLeft className="size-4" /> Back
        </Button>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground sm:inline">To get a PDF, choose “Save as PDF” in the print dialog.</span>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="size-4" /> Print or save as PDF
          </Button>
        </div>
      </div>
      <Outlet />
    </div>
  ); */
}
