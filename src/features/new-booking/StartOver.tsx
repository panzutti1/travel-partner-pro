// «ابدأ حجز جديد» beside the page title (owner 2026-11-29: «لو خرجت … ورجعت خلال الـ 30 دقيقة … عايز زرار
// ابدأ حجز جديد جنب كلمة حجز جديد … واضح بلون جميل»): shown while a half-made booking is on the page; asks
// before throwing it away. The route puts an empty slot (`START_OVER_SLOT`) in the header's actions.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { RotateCcw } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const START_OVER_SLOT = "nb-start-over";

export function StartOverSlot() {
  return <div id={START_OVER_SLOT} className="contents" />;
}

export function StartOver({ show, onStart }: { show: boolean; onStart: () => void }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [ask, setAsk] = useState(false);
  useEffect(() => setHost(document.getElementById(START_OVER_SLOT)), []);
  if (!host || !show) return null;
  return createPortal(
    <>
      <button
        type="button"
        onClick={() => setAsk(true)}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-l from-[oklch(0.85_0.12_78)] to-[oklch(0.74_0.14_62)] px-5 text-sm font-bold text-[oklch(0.25_0.05_60)] shadow-[0_6px_20px_-6px_oklch(0.74_0.14_62/0.7)] transition-transform hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[oklch(0.85_0.12_78)] focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <RotateCcw className="size-4" />
        ابدأ حجز جديد
      </button>
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>تبدأ حجز جديد؟</AlertDialogTitle>
            <AlertDialogDescription>
              الحجز اللي كنت بتعمله (لسه ما اتحجزش) هيتشال، وتبدأ صفحة فاضية.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>لا، كمّل الحجز ده</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onStart();
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              أيوه، ابدأ من الأول
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>,
    host,
  );
}
