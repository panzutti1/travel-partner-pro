// «فندق جديد» (owner 2026-11-25): an outside hotel bought direct that we never dealt with. The agent types the basic
// data here; the hotel is registered at once with its own supplier account (accounts, statements, «كشف الوصول») and
// gets picked on the booking line. The rest of its data is completed later on the hotel page.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, LoaderCircle, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { destinationsQuery } from "@/features/master-data/api";
import { cn } from "@/lib/utils";
import { bookingSourcesQuery, quickAddHotel, type QuickHotel } from "./api";

/** What stops the save, in the order of the form ("" = fine). */
export function newHotelProblem(f: { name: string; phone: string; email: string }) {
  if (f.name.trim().length < 2) return "اكتب اسم الفندق";
  const digits = f.phone.replace(/\D/g, "");
  if (f.phone.trim() && digits.length < 7) return "رقم تليفون الفندق مش مظبوط";
  if (f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()))
    return "إيميل الفندق مكتوب غلط";
  return "";
}

export function NewHotelDialog({
  initialName = "",
  initialCity = "",
  onClose,
  onAdded,
}: {
  initialName?: string;
  initialCity?: string;
  onClose: () => void;
  onAdded: (h: QuickHotel) => void;
}) {
  const qc = useQueryClient();
  const dest = useQuery(destinationsQuery);
  const [f, setF] = useState({
    name: initialName,
    city: initialCity,
    address: "",
    phone: "",
    email: "",
    stars: 0,
  });
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const problem = newHotelProblem(f);
  const set = (p: Partial<typeof f>) => setF((c) => ({ ...c, ...p }));

  async function save() {
    setTried(true);
    if (problem) return;
    setBusy(true);
    try {
      const h = await quickAddHotel({ ...f, stars: f.stars || null });
      await qc.invalidateQueries({ queryKey: bookingSourcesQuery.queryKey });
      toast.success(
        h.existing
          ? `«${h.name}» متسجل عندنا قبل كده — اخترناه`
          : `«${h.name}» اتسجل فندق ومورد (${h.code}) — كمّل بياناته بعدين من صفحة الفندق`,
      );
      onAdded(h);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تسجيل الفندق");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="w-[min(96vw,560px)] max-w-none sm:max-w-none">
        <DialogTitle className="flex items-center gap-2">
          <Building2 className="size-5 text-primary" /> فندق جديد
        </DialogTitle>
        <DialogDescription>
          البيانات الأساسية بس. الفندق بيتسجل عندنا وبيتعمله حساب مورد على طول، فالحجز والحسابات
          وكشف الوصول بيمشوا عليه. باقي البيانات تكمّلها بعدين من صفحة الفندق.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">اسم الفندق *</span>
            <Input
              autoFocus
              value={f.name}
              maxLength={200}
              onChange={(e) => set({ name: e.target.value })}
              className={cn(tried && f.name.trim().length < 2 && "border-bad")}
              placeholder="مثلًا: فندق النيل فيو"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">المدينة</span>
              <Input
                value={f.city}
                maxLength={80}
                list="new-hotel-cities"
                onChange={(e) => set({ city: e.target.value })}
                placeholder="الغردقة، شرم الشيخ…"
              />
              <datalist id="new-hotel-cities">
                {(dest.data ?? [])
                  .filter((d) => d.is_active)
                  .map((d) => (
                    <option key={d.id} value={d.name} />
                  ))}
              </datalist>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">المكان / العنوان</span>
              <Input
                value={f.address}
                maxLength={300}
                onChange={(e) => set({ address: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">تليفون الحجوزات</span>
              <Input
                dir="ltr"
                inputMode="tel"
                value={f.phone}
                maxLength={40}
                onChange={(e) => set({ phone: e.target.value })}
                className={cn(tried && problem.includes("تليفون") && "border-bad")}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">إيميل الحجوزات</span>
              <Input
                dir="ltr"
                type="email"
                value={f.email}
                maxLength={200}
                onChange={(e) => set({ email: e.target.value })}
                className={cn(tried && problem.includes("إيميل") && "border-bad")}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">النجوم</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`${n} نجوم`}
                aria-pressed={f.stars === n}
                onClick={() => set({ stars: f.stars === n ? 0 : n })}
                className="text-amber-500"
              >
                <Star className={cn("size-5", n <= f.stars ? "fill-current" : "opacity-40")} />
              </button>
            ))}
          </div>
          {tried && problem && <p className="text-sm text-bad">{problem}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              إلغاء
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <LoaderCircle className="size-4 animate-spin" />}
              سجّل الفندق واختاره
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
