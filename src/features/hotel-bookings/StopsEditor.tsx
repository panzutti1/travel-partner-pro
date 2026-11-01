// Pickup points of one transport route (supplier page): where the bus leaves from and when,
// going (in the «from» city) and coming back (in the «to» city).
import { Clock3, MapPin, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TransportStop } from "./api";

export function StopsEditor({
  stops,
  from,
  to,
  onChange,
}: {
  stops: TransportStop[];
  from: string;
  to: string;
  onChange: (s: TransportStop[]) => void;
}) {
  const side = (s: TransportStop["side"], title: string, ph: string) => {
    const rows = stops.map((x, i) => ({ x, i })).filter(({ x }) => x.side === s);
    const set = (i: number, p: Partial<TransportStop>) =>
      onChange(stops.map((x, j) => (j === i ? { ...x, ...p } : x)));
    return (
      <div className="space-y-1.5">
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <MapPin className="size-3.5" /> {title}
        </p>
        {rows.map(({ x, i }) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_6.5rem_2rem] items-center gap-1.5">
            <Input
              aria-label={`${title} — المكان ${i + 1}`}
              className="h-8 text-sm"
              maxLength={150}
              placeholder={ph}
              value={x.place}
              onChange={(e) => set(i, { place: e.target.value })}
            />
            <Input
              aria-label={`${title} — الساعة ${i + 1}`}
              type="time"
              dir="ltr"
              className="h-8 text-sm"
              value={x.time}
              onChange={(e) => set(i, { time: e.target.value })}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8 text-muted-foreground"
              aria-label="شيل المكان"
              onClick={() => onChange(stops.filter((_, j) => j !== i))}
            >
              <X className="size-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 text-xs"
          onClick={() => onChange([...stops, { side: s, place: "", time: "" }])}
        >
          <Plus className="size-3.5" /> مكان تحرك
        </Button>
      </div>
    );
  };
  return (
    <div className="col-span-full rounded-md bg-muted/40 p-2.5">
      <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <Clock3 className="size-4 text-primary" /> أماكن ومواعيد التحرك
        <span className="text-xs font-normal text-muted-foreground">
          — بتظهر جاهزة في «حجز جديد» والموظف يقدر يغيّر الساعة
        </span>
      </p>
      <div className="grid gap-3">
        {side("go", `الذهاب — من ${from.trim() || "…"}`, "مدينة نصر — ميدان الحجاز")}
        {side("back", `العودة — من ${to.trim() || "…"}`, "الغردقة — موقف الدهار")}
      </div>
    </div>
  );
}
