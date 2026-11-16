// «مستلم الخدمة» on «حجز جديد»: the person who receives the service (name + phone), how many adults
// are with him and the children's ages. The customer (a company or a person) is a separate section.
// Names of the people with him are optional; hotels price children by age, so a child needs one.
import { useState } from "react";
import { Baby, ChevronDown, Minus, Plus, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { partySize, phoneOk, type Pax } from "./model";

function Counter({
  label,
  value,
  onChange,
  max,
  icon,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  max: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5">
      <span className="text-muted-foreground">{icon}</span>
      <span className="text-sm">{label}</span>
      <div className="ms-auto flex items-center gap-1">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={`أقل — ${label}`}
          disabled={value <= 0}
          onClick={() => onChange(value - 1)}
        >
          <Minus className="size-3.5" />
        </Button>
        <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">
          {value}
        </span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={`أكتر — ${label}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          <Plus className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function ReceiverSection({
  pax,
  onPax,
  following,
}: {
  pax: readonly Pax[];
  onPax: (next: Pax[]) => void;
  /** adding services to a booked trip: the people come from the booking */
  following: boolean;
}) {
  const receiver = pax[0];
  const adults = pax.slice(1).filter((p) => p.type === "adult");
  const kids = pax.slice(1).filter((p) => p.type === "child");
  const [names, setNames] = useState(() => adults.some((p) => p.name.trim() || p.phone.trim()));
  const set = (k: number, patch: Partial<Pax>) =>
    onPax(pax.map((p) => (p.key === k ? { ...p, ...patch } : p)));
  const total = pax.filter((p) => p.type === "adult").length;

  return (
    <section
      id="nb-pax"
      className="vx-card scroll-mt-24 rounded-2xl border bg-card p-5 shadow-sm"
      aria-label="مستلم الخدمة"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <UserRound className="size-4" />
        </span>
        <h2 className="font-semibold">مستلم الخدمة</h2>
        <span className="text-xs text-muted-foreground">
          {total} بالغ{kids.length ? ` · ${kids.length} طفل` : ""}
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <Input
          aria-label="اسم مستلم الخدمة"
          placeholder="اسم مستلم الخدمة"
          maxLength={120}
          className="h-10"
          value={receiver?.name ?? ""}
          onChange={(e) => receiver && set(receiver.key, { name: e.target.value })}
        />
        <Input
          aria-label="تليفون مستلم الخدمة"
          placeholder="تليفونه (اختياري)"
          dir="ltr"
          inputMode="tel"
          maxLength={40}
          className={cn(
            "h-10 tabular-nums",
            receiver?.phone && !phoneOk(receiver.phone) && "border-bad",
          )}
          value={receiver?.phone ?? ""}
          onChange={(e) => receiver && set(receiver.key, { phone: e.target.value })}
        />
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Counter
          label="معاه كام فرد بالغ"
          icon={<Plus className="size-4" />}
          value={adults.length}
          max={99}
          onChange={(n) => onPax(partySize(pax, n, kids.length))}
        />
        <Counter
          label="أطفال"
          icon={<Baby className="size-4" />}
          value={kids.length}
          max={30}
          onChange={(n) => onPax(partySize(pax, adults.length, n))}
        />
      </div>

      {kids.length > 0 && (
        <ol className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="الأطفال">
          {kids.map((p, i) => (
            <li key={p.key} className="flex items-center gap-2">
              <span className="w-12 shrink-0 text-xs text-muted-foreground">طفل {i + 1}</span>
              <Input
                aria-label={`سن الطفل ${i + 1}`}
                placeholder="السن"
                type="number"
                min={0}
                max={17}
                dir="ltr"
                className={cn("h-9 w-20 tabular-nums", p.age.trim() === "" && "border-warn")}
                value={p.age}
                onChange={(e) => set(p.key, { age: e.target.value })}
              />
              <Input
                aria-label={`اسم الطفل ${i + 1}`}
                placeholder="الاسم (اختياري)"
                maxLength={120}
                className="h-9 min-w-0 flex-1"
                value={p.name}
                onChange={(e) => set(p.key, { name: e.target.value })}
              />
            </li>
          ))}
        </ol>
      )}

      {adults.length > 0 && (
        <div className="mt-3">
          <button
            type="button"
            className="flex items-center gap-1 text-sm font-medium text-primary"
            aria-expanded={names}
            onClick={() => setNames((v) => !v)}
          >
            <ChevronDown className={cn("size-4 transition-transform", names && "rotate-180")} />
            أسماء اللي معاه (اختياري)
          </button>
          {names && (
            <ol className="mt-2 grid gap-2" aria-label="أسماء اللي معاه">
              {adults.map((p, i) => (
                <li
                  key={p.key}
                  className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[3.5rem_minmax(0,1fr)_12rem]"
                >
                  <span className="text-xs text-muted-foreground">فرد {i + 2}</span>
                  <Input
                    aria-label={`اسم الفرد ${i + 2}`}
                    placeholder="الاسم زي الباسبور"
                    maxLength={120}
                    className="h-9"
                    value={p.name}
                    onChange={(e) => set(p.key, { name: e.target.value })}
                  />
                  <Input
                    aria-label={`تليفون الفرد ${i + 2}`}
                    placeholder="التليفون (اختياري)"
                    dir="ltr"
                    inputMode="tel"
                    maxLength={40}
                    className={cn(
                      "h-9 tabular-nums max-sm:col-start-2",
                      p.phone && !phoneOk(p.phone) && "border-bad",
                    )}
                    value={p.phone}
                    onChange={(e) => set(p.key, { phone: e.target.value })}
                  />
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        {following
          ? "دول ناس الحجز — أي خدمة تضيفها بتاخدهم من هنا."
          : "مستلم الخدمة هو اللي بيستلم الخدمة ويظهر في الفاوتشر — ممكن يكون غير العميل (الشركة أو الفرد اللي فوق). الأسماء اختياري، وسن كل طفل لازم عشان سعر الفندق."}
      </p>
    </section>
  );
}
