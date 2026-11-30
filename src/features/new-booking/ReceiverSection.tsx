// «مستلم الخدمة» on «حجز جديد»: the person who receives the service (name + phone), how many adults
// are with him and the children's ages. The customer (a company or a person) is a separate section.
// Names of the people with him are optional; hotels price children by age, so a child needs one.
import { useState } from "react";
import { ChevronDown, Minus, Phone, Plus, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { CountInput } from "@/components/app/CountInput";
import { partySize, phoneOk, type Pax } from "./model";

/** «معاه كام فرد بالغ؟» / «أطفال»: label over a − n + pill, as in the reference (owner 2026-11-30) */
function Counter({
  label,
  hint,
  value,
  onChange,
  icon,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (n: number) => void;
  icon: React.ReactNode;
}) {
  return (
    <div className="vnb-f">
      <span className="lb">
        {label} {hint ? <small>{hint}</small> : null}
      </span>
      <div className="vnb-cnt">
        {icon}
        <div className="vnb-step">
          <button
            type="button"
            aria-label={`أقل — ${label}`}
            disabled={value <= 0}
            onClick={() => onChange(value - 1)}
          >
            <Minus className="size-4" />
          </button>
          <CountInput value={value} onChange={onChange} label={label} />
          <button type="button" aria-label={`أكتر — ${label}`} onClick={() => onChange(value + 1)}>
            <Plus className="size-4" />
          </button>
        </div>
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
    <section id="nb-pax" className="vnb-card scroll-mt-24" aria-label="بيانات العميل">
      <div className="vnb-row">
        <h2 className="vnb-h">
          <UserRound aria-hidden /> بيانات العميل
        </h2>
        <div className="body vnb-fields">
          <label className="vnb-f">
            <span className="lb">اسم العميل</span>
            <span className="vnb-in">
              <UserRound aria-hidden />
              <input
                aria-label="اسم العميل"
                placeholder="أدخل اسم العميل"
                maxLength={120}
                value={receiver?.name ?? ""}
                onChange={(e) => receiver && set(receiver.key, { name: e.target.value })}
              />
            </span>
          </label>
          <label className="vnb-f">
            <span className="lb">
              رقم الهاتف <small>(اختياري)</small>
            </span>
            <span className="vnb-in">
              <Phone aria-hidden />
              <input
                aria-label="تليفون العميل"
                placeholder="+20 1XXXXXXXXX"
                dir="ltr"
                inputMode="tel"
                maxLength={40}
                className="num text-end"
                aria-invalid={!!receiver?.phone && !phoneOk(receiver.phone)}
                value={receiver?.phone ?? ""}
                onChange={(e) => receiver && set(receiver.key, { phone: e.target.value })}
              />
            </span>
          </label>
          <Counter
            label="معاه كام فرد بالغ؟"
            icon={<UserRound aria-hidden />}
            value={adults.length}
            onChange={(n) => onPax(partySize(pax, n, kids.length))}
          />
          <Counter
            label="أطفال"
            hint="(اختياري)"
            icon={<Users aria-hidden />}
            value={kids.length}
            onChange={(n) => onPax(partySize(pax, adults.length, n))}
          />
        </div>
      </div>
      <span className="sr-only">
        {total} بالغ{kids.length ? ` · ${kids.length} طفل` : ""}
      </span>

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

      {following ? (
        <p className="vnb-note">دول ناس الحجز — أي خدمة تضيفها بتاخدهم من هنا.</p>
      ) : kids.length > 0 ? (
        <p className="vnb-note">سن كل طفل لازم عشان سعر الفندق.</p>
      ) : null}
    </section>
  );
}
