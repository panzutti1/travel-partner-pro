// Umrah / Hajj in «حجز جديد».
//  • ProgramBooking — a program from the catalog, shown like the company's flyer: pick the program,
//    the hotel option, people per room (double/triple/quad, children, infants), then the names.
//  • PilgrimageExternal — another company's program: call them, type their program in the same
//    shape (hotel options, price and company price per room); it then shows as the same card and is
//    booked with the same steps, priced on the page and sent as an outside service with the names.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bus,
  Gift,
  Stamp,
  Users,
  Utensils,
  Building2,
  CalendarDays,
  Check,
  Landmark,
  MapPin,
  Minus,
  MoonStar,
  Pencil,
  Phone,
  Plane,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/app/ui";
import { formatMoney, todayIso } from "@/features/operations/model";
import { serviceSuppliersQuery, servicesOf } from "@/features/hotel-bookings/api";
import { offersQuery, type Offer } from "./api";
import { syncExternal, type Pax, type ServiceLine, onlyPicked } from "./model";
import {
  ROOM_KINDS,
  ROOM_LABEL,
  emptyPick,
  formProgram,
  fromPrice,
  pickPersons,
  pickTotal,
  pickText,
  type Program,
  type ProgramPick,
  type RoomKind,
} from "./program";
import { ProgramEditor, programForm } from "./ProgramEditor";
import { Label, Step } from "./trip-parts";
import { CountInput } from "@/components/app/CountInput";

const dateAr = (d: string | null | undefined) =>
  d
    ? new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(d))
    : "";

/** Names follow the head count: keep typed names, fill new places from the passengers. */
export function fitNames(names: readonly string[], count: number, pax: readonly Pax[]) {
  const next = names.slice(0, count);
  while (next.length < count) {
    const free = pax.find((p) => p.name.trim() && !next.includes(p.name));
    next.push(free?.name ?? "");
  }
  return next;
}

export function Counter({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border p-2.5", disabled && "opacity-50")}>
      <p className="text-sm font-medium">{label}</p>
      {hint && <p className="text-xs text-muted-foreground tabular-nums">{hint}</p>}
      <div className="mt-1.5 flex items-center gap-1">
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-8"
          aria-label={`${label} أقل`}
          disabled={disabled || value <= 0}
          onClick={() => onChange(value - 1)}
        >
          <Minus className="size-4" />
        </Button>
        <CountInput
          value={value}
          onChange={onChange}
          label={label}
          disabled={disabled}
          className="h-8"
        />
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-8"
          aria-label={`${label} زيادة`}
          disabled={disabled}
          onClick={() => onChange(value + 1)}
        >
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function Names({
  names,
  pax,
  listId,
  onChange,
}: {
  names: string[];
  pax: readonly Pax[];
  listId: string;
  onChange: (n: string[]) => void;
}) {
  return (
    <>
      <datalist id={listId}>
        {pax
          .filter((p) => p.name.trim())
          .map((p) => (
            <option key={p.key} value={p.name.trim()} />
          ))}
      </datalist>
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {names.map((name, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-teal-500/12 text-xs font-bold text-teal-800 tabular-nums dark:text-teal-200">
              {i + 1}
            </span>
            <Input
              aria-label={`اسم الفرد ${i + 1}`}
              list={listId}
              maxLength={120}
              placeholder="الاسم زي الباسبور"
              className="h-9"
              value={name}
              onChange={(e) => {
                const next = [...names];
                next[i] = e.target.value;
                onChange(next);
              }}
            />
          </li>
        ))}
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">
        اكتب أي اسم — مش لازم يكون من المسافرين أو العميل.
      </p>
    </>
  );
}

// ------------------------------------------------------------------ program from the catalog
export function ProgramBooking({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  const offers = useQuery(offersQuery({ kind: line.kind as "umrah" | "hajj", on: "" }));
  const programs = (offers.data ?? []).filter((o) => o.program);
  const picked = programs.find((o) => o.id === line.offerId) ?? null;
  const prog = line.offer?.program ?? picked?.program ?? null;
  const pick = line.programPick ?? emptyPick();
  const names = line.seatNames ?? [];
  const word = line.kind === "hajj" ? "الحج" : "العمرة";

  const choose = (o: Offer) =>
    onChange({
      ...line,
      offerId: o.id,
      supplierId: "",
      title: "",
      currency: o.currency,
      sell: "",
      date: o.valid_from && o.valid_from >= todayIso() ? o.valid_from : line.date,
      offer: {
        sell: o.sell,
        min: null,
        pricing: "person",
        currency: o.currency,
        program: o.program,
        supplier: o.supplier_id,
      },
      programPick: emptyPick(),
      seatNames: [],
      pax: null,
    });

  if (!picked || !prog)
    return (
      <Step n={1} title={`اختار برنامج ${word}`}>
        {offers.isLoading ? (
          <Loading label="جارٍ تحميل البرامج" />
        ) : programs.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش برامج {word} متسجلة — ضيفها من «العروض والباقات»، أو اختار «خارجي».
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 [&>li]:min-w-0">
            {programs.map((o) => (
              <li key={o.id}>
                <ProgramCard info={offerCard(o)} onPick={() => choose(o)} />
              </li>
            ))}
          </ul>
        )}
      </Step>
    );

  return (
    <div className="space-y-5">
      <Step n={1} title={`البرنامج`} done>
        <ProgramCard
          info={offerCard(picked)}
          compact
          onPick={() =>
            onChange({
              ...line,
              offerId: "",
              offer: null,
              programPick: undefined,
              seatNames: undefined,
            })
          }
        />
      </Step>
      <PickSteps
        n0={2}
        prog={prog}
        currency={picked.currency}
        pick={pick}
        names={names}
        pax={pax}
        listId={`prog-names-${line.key}`}
        agreed={line.sell}
        onPick={(pk) =>
          onChange({ ...line, programPick: pk, seatNames: fitNames(names, pickPersons(pk), pax) })
        }
        onNames={(n) => onChange({ ...line, seatNames: n })}
        onAgreed={(v) => onChange({ ...line, sell: v })}
      />
    </div>
  );
}

/** The booking steps of a program (ours or another company's): hotel option → people per room
    type, children and infants → a passport name per person → papers and notes. */
function PickSteps({
  n0,
  prog,
  currency,
  pick,
  names,
  pax,
  listId,
  agreed,
  cost,
  onPick,
  onNames,
  onAgreed,
}: {
  n0: number;
  prog: Program;
  currency: string;
  pick: ProgramPick;
  names: string[];
  pax: readonly Pax[];
  listId: string;
  agreed: string;
  /** another company's program: what we pay them for this pick */
  cost?: number | null;
  onPick: (pk: ProgramPick) => void;
  onNames: (n: string[]) => void;
  onAgreed: (v: string) => void;
}) {
  const total = pickTotal(prog, pick);
  const opt = prog.options[pick.option];
  const agreedN = agreed.trim() === "" ? null : Number(agreed);
  const sellN = agreedN !== null && Number.isFinite(agreedN) ? agreedN : total;
  return (
    <>
      <Step n={n0} title="اختار الفنادق" done={Boolean(opt)}>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>li]:min-w-0">
          {prog.options.map((o, i) => {
            const on = i === pick.option;
            return (
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick({ ...pick, option: i })}
                  className={cn(
                    "flex h-full w-full flex-col gap-2 rounded-xl border p-3 text-start transition-colors",
                    on
                      ? "border-primary bg-primary/6 ring-1 ring-primary/40"
                      : "hover:border-primary/40",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border",
                        on && "border-primary bg-primary text-primary-foreground",
                      )}
                    >
                      {on && <Check className="size-3" />}
                    </span>
                    <span className="font-semibold">{o.name || `اختيار ${i + 1}`}</span>
                  </span>
                  <ul className="space-y-1 text-sm">
                    {o.stays.map((st, j) => (
                      <li key={j} className="flex items-start gap-1.5">
                        <Building2 className="mt-0.5 size-3.5 shrink-0 text-teal-600" />
                        <span>
                          <b className="font-medium">{st.city}</b>{" "}
                          {st.nights > 0 && `· ${st.nights} ليالي`} — {st.hotel}
                          {st.note && (
                            <span className="text-xs text-muted-foreground"> ({st.note})</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <span className="mt-auto grid grid-cols-3 gap-1 text-center">
                    {ROOM_KINDS.map((k) => (
                      <span key={k} className="rounded-md bg-muted/70 px-1 py-1">
                        <span className="block text-[11px] text-muted-foreground">
                          {ROOM_LABEL[k]}
                        </span>
                        <span className="block text-sm font-semibold tabular-nums">
                          {o.prices[k] !== undefined ? formatMoney(o.prices[k]!, currency) : "—"}
                        </span>
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Step>

      {opt && (
        <>
          <Step n={n0 + 1} title="عدد الأفراد في الغرف" done={pickPersons(pick) > 0}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {ROOM_KINDS.map((k: RoomKind) => (
                <Counter
                  key={k}
                  label={`${ROOM_LABEL[k]} (فرد)`}
                  hint={
                    opt.prices[k] !== undefined
                      ? `${formatMoney(opt.prices[k]!, currency)} للفرد`
                      : "مش متاح"
                  }
                  value={pick.rooms[k]}
                  disabled={opt.prices[k] === undefined}
                  onChange={(n) =>
                    onPick({ ...pick, rooms: { ...pick.rooms, [k]: Math.max(0, n) } })
                  }
                />
              ))}
              <Counter
                label={`طفل${prog.child_age ? ` (${prog.child_age})` : ""}`}
                hint={
                  prog.child_price !== null ? formatMoney(prog.child_price, currency) : "مش متاح"
                }
                value={pick.children}
                disabled={prog.child_price === null}
                onChange={(n) => onPick({ ...pick, children: Math.max(0, n) })}
              />
              <Counter
                label="رضيع (0–2)"
                hint={
                  prog.infant_price !== null ? formatMoney(prog.infant_price, currency) : "مش متاح"
                }
                value={pick.infants}
                disabled={prog.infant_price === null}
                onChange={(n) => onPick({ ...pick, infants: Math.max(0, n) })}
              />
            </div>
            {pickPersons(pick) > 0 && (
              <div className="mt-2 flex flex-wrap items-end justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2">
                <div>
                  <p className="text-xs text-muted-foreground">{pickText(pick)}</p>
                  <p className="text-lg font-bold tabular-nums">
                    {total !== null ? formatMoney(total, currency) : "—"}
                  </p>
                  {cost !== undefined && (
                    <p className="text-xs tabular-nums text-muted-foreground">
                      سعر الشركة{" "}
                      {cost !== null ? formatMoney(cost, currency) : "— (اكتبه في البرنامج)"}
                      {cost !== null && sellN !== null && (
                        <span className={cn("ms-2", sellN - cost >= 0 ? "text-good" : "text-bad")}>
                          ربح {formatMoney(sellN - cost, currency)}
                        </span>
                      )}
                    </p>
                  )}
                </div>
                <label className="w-44">
                  <Label>السعر المتفق عليه</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={0}
                    aria-label="السعر المتفق عليه للبرنامج"
                    placeholder={total !== null ? String(total) : ""}
                    className="h-9 tabular-nums"
                    value={agreed}
                    onChange={(e) => onAgreed(e.target.value)}
                  />
                </label>
              </div>
            )}
          </Step>

          {names.length > 0 && (
            <Step
              n={n0 + 2}
              title="الأسماء (زي الباسبور)"
              done={names.every((n) => n.trim().length >= 2)}
            >
              <Names names={names} pax={pax} listId={listId} onChange={onNames} />
            </Step>
          )}

          {(prog.papers.length > 0 || prog.notes) && (
            <div className="grid gap-3 rounded-lg border border-dashed p-3 text-sm sm:grid-cols-2">
              {prog.papers.length > 0 && (
                <div>
                  <p className="mb-1 font-medium">الأوراق المطلوبة</p>
                  <ol className="list-inside list-decimal space-y-0.5 text-muted-foreground">
                    {prog.papers.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ol>
                </div>
              )}
              {prog.notes && (
                <div>
                  <p className="mb-1 font-medium">ملاحظات</p>
                  <p className="whitespace-pre-line text-muted-foreground">{prog.notes}</p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** «45,600 ج» — whole pounds, the way flyers show prices. */
export function Price({
  v,
  currency,
  className,
}: {
  v: number;
  currency: string;
  className?: string;
}) {
  return (
    <span className={cn("whitespace-nowrap tabular-nums", className)}>
      {new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(v)}
      <span className="ms-1 text-[0.7em] font-medium opacity-70">
        {currency === "EGP" ? "ج" : currency}
      </span>
    </span>
  );
}

const includeIcon = (x: string) =>
  /طيران|تذكرة/.test(x)
    ? Plane
    : /إقامة|فندق/.test(x)
      ? Building2
      : /نقل|باص/.test(x)
        ? Bus
        : /مزار/.test(x)
          ? Landmark
          : /إشراف|مشرف/.test(x)
            ? Users
            : /تأشيرة|باركود/.test(x)
              ? Stamp
              : /وجب|أكل/.test(x)
                ? Utensils
                : /هدي/.test(x)
                  ? Gift
                  : Check;

/** The route «القاهرة ← جدة ← المدينة ← القاهرة» as stops joined by a plane. */
function RouteStrip({ route }: { route: string }) {
  const stops = route
    .split(/←|->|→|–|-/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (stops.length < 2) return <span>{route}</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {stops.map((x, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <Plane className="size-3.5 text-sky-600 rtl:-scale-x-100" />}
          <span className="rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-900 dark:text-sky-100">
            {x}
          </span>
        </span>
      ))}
    </span>
  );
}

/** A program as a card, like the company's flyer: header band, route, hotel options with room
    prices, what's included, and the company with a call button. */
type CardInfo = {
  kind: string;
  title: string;
  date: string | null;
  currency: string;
  program: Program;
  supplierName: string;
  supplierPhone: string | null;
};

const offerCard = (o: Offer): CardInfo => ({
  kind: o.kind,
  title: o.title,
  date: o.valid_from,
  currency: o.currency,
  program: o.program!,
  supplierName: o.supplier_name,
  supplierPhone: o.supplier_phone,
});

function ProgramCard({
  info: o,
  onPick,
  compact,
  action,
}: {
  info: CardInfo;
  onPick?: () => void;
  compact?: boolean;
  /** button text and look (default «احجز البرنامج ده», or «غيّر البرنامج» when compact) */
  action?: { label: string; outline?: boolean; icon?: boolean };
}) {
  const p = o.program;
  const from = fromPrice(p);
  const Icon = o.kind === "hajj" ? Landmark : MoonStar;
  const rooms = ROOM_KINDS.filter((k) => p.options.some((x) => x.prices[k] !== undefined));
  return (
    <article className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <header className="relative flex flex-wrap items-center gap-4 bg-[linear-gradient(120deg,#0b4f55,#0e6b73_55%,#c8892f)] px-4 py-4 text-white">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/30 max-sm:hidden">
          <Icon className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="text-lg font-bold leading-snug">{o.title || "اسم البرنامج"}</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            {o.date && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5">
                <CalendarDays className="size-3.5" /> {dateAr(o.date)}
              </span>
            )}
            {(p.days > 0 || p.nights > 0) && (
              <span className="rounded-full bg-white/15 px-2.5 py-0.5">
                {[p.days > 0 ? `${p.days} يوم` : "", p.nights > 0 ? `${p.nights} ليلة` : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
            {p.airline && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5">
                <Plane className="size-3.5" /> {p.airline}
              </span>
            )}
          </div>
        </div>
        {from !== null && (
          <div className="rounded-xl bg-white px-3 py-2 text-end text-foreground shadow-sm max-sm:flex max-sm:w-full max-sm:items-center max-sm:justify-between">
            <p className="text-[11px] text-muted-foreground">يبدأ من / للفرد</p>
            <p className="text-2xl font-extrabold text-[#0e6b73]">
              <Price v={from} currency={o.currency} />
            </p>
          </div>
        )}
      </header>

      {!compact && (
        <div className="space-y-4 p-4">
          {p.route && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">خط السير</p>
              <RouteStrip route={p.route} />
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
              الإقامة والأسعار (للفرد في الغرفة)
            </p>
            <div className="overflow-hidden rounded-xl border">
              {p.options.map((x, i) => (
                <div
                  key={i}
                  className={cn(
                    "grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center",
                    i > 0 && "border-t",
                    i % 2 === 1 && "bg-muted/30",
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    {x.name && <p className="text-sm font-semibold">{x.name}</p>}
                    {x.stays.map((st, j) => (
                      <p key={j} className="flex items-start gap-1.5 text-sm leading-snug">
                        <Building2 className="mt-0.5 size-4 shrink-0 text-teal-600" />
                        <span>
                          <b className="font-semibold">{st.city}</b>
                          {st.nights > 0 && (
                            <span className="text-muted-foreground"> · {st.nights} ليالي</span>
                          )}
                          <span> — {st.hotel}</span>
                          {st.note && (
                            <span className="ms-1 rounded bg-amber-500/12 px-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                              {st.note}
                            </span>
                          )}
                        </span>
                      </p>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:w-80">
                    {rooms.map((k) => (
                      <div
                        key={k}
                        className="rounded-lg bg-background px-2 py-1.5 text-center ring-1 ring-border"
                      >
                        <p className="text-[11px] text-muted-foreground">{ROOM_LABEL[k]}</p>
                        <p className="text-base font-bold">
                          {x.prices[k] !== undefined ? (
                            <Price v={x.prices[k]!} currency={o.currency} />
                          ) : (
                            "—"
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {(p.child_price !== null || p.infant_price !== null) && (
              <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {p.child_price !== null && (
                  <span>
                    الطفل{p.child_age ? ` (${p.child_age})` : ""}:{" "}
                    <b className="text-foreground">
                      <Price v={p.child_price} currency={o.currency} />
                    </b>
                  </span>
                )}
                {p.infant_price !== null && (
                  <span>
                    الرضيع (0–2):{" "}
                    <b className="text-foreground">
                      <Price v={p.infant_price} currency={o.currency} />
                    </b>
                  </span>
                )}
              </p>
            )}
          </div>

          {p.includes.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">البرنامج بيشمل</p>
              <ul className="flex flex-wrap gap-2">
                {p.includes.map((x) => {
                  const I = includeIcon(x);
                  return (
                    <li
                      key={x}
                      className="flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-teal-500/8 py-1 pe-3 ps-1 text-xs font-medium text-teal-900 dark:text-teal-100"
                    >
                      <span className="grid size-6 place-items-center rounded-full bg-teal-600 text-white">
                        <I className="size-3.5" />
                      </span>
                      {x}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-4 py-2.5">
        <span className="min-w-0 flex-1 text-sm">
          <span className="text-xs text-muted-foreground">الشركة: </span>
          <b className="font-medium">{o.supplierName}</b>
        </span>
        {o.supplierPhone && (
          <a
            href={`tel:${o.supplierPhone}`}
            dir="ltr"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium tabular-nums hover:bg-muted"
          >
            <Phone className="size-4 text-primary" /> {o.supplierPhone}
          </a>
        )}
        {onPick && (
          <Button
            type="button"
            variant={(action?.outline ?? compact) ? "outline" : "default"}
            className="h-9 px-5"
            onClick={onPick}
          >
            {action?.icon && <Pencil className="size-4" />}
            {action?.label ?? (compact ? "غيّر البرنامج" : "احجز البرنامج ده")}
          </Button>
        )}
      </footer>
    </article>
  );
}

// ------------------------------------------------------------------ another company's program
const typedNum = (v: string) => {
  const t = v.trim();
  if (t === "") return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};

export function PilgrimageExternal({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  const f = line.extProgram ?? programForm(null, null);
  const { program } = formProgram(f);
  const pick = line.programPick ?? emptyPick();
  const names = line.seatNames ?? [];
  const word = line.kind === "hajj" ? "الحج" : "العمرة";
  const title = (line.details["program"] ?? "").trim();
  const hasPrices = program.options.some((o) => Object.keys(o.prices).length > 0);
  const typedOk = title.length >= 2 && hasPrices;
  const [editing, setEditing] = useState(!typedOk);
  const update = (p: Partial<ServiceLine>) =>
    onChange(syncExternal({ ...line, extProgram: f, ...p }));
  const companies = useQuery(
    serviceSuppliersQuery({
      kind: line.kind as "umrah" | "hajj",
      q: "",
      country: "",
      from: "",
      to: "",
    }),
  );
  const company = companies.data?.find((c) => c.party_id === line.supplierId) ?? null;

  return (
    <div className="space-y-5">
      <Step
        n={1}
        title={`شركات ${word} — اتصل وخد البرنامج والسعر`}
        done={Boolean(line.supplierId)}
      >
        <QuickAddCompany
          offer={line.kind === "hajj" ? "hajj" : "umrah"}
          onAdded={(id) => update({ supplierId: id })}
          className="mb-2"
        />
        {!companies.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.data.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش شركات {word} متسجلة — التعاقدات بتضيفها من «إضافة خدمة» أو زرار «شركة مش موجودة».
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>li]:min-w-0">
            {onlyPicked(companies.data, line.supplierId).map((c) => {
              const on = c.party_id === line.supplierId;
              const what = servicesOf(c)
                .filter((s) => s.kind === line.kind)
                .map((s) => s.title)
                .filter(Boolean);
              return (
                <li key={c.party_id}>
                  <div
                    className={cn(
                      "flex h-full flex-col gap-2 rounded-xl border p-3 transition-colors",
                      on
                        ? "border-primary bg-primary/6 ring-1 ring-primary/40"
                        : "hover:border-primary/40",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-300">
                        <MoonStar className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-snug">
                          <SupplierLink id={c.party_id} name={c.name} newTab />
                        </p>
                        {what.length > 0 && (
                          <p className="text-xs text-muted-foreground">{what.join(" · ")}</p>
                        )}
                      </div>
                      {on && <Check className="size-5 shrink-0 text-primary" />}
                    </div>
                    <div className="mt-auto flex items-center gap-2">
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          dir="ltr"
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border bg-background px-2 text-sm font-medium tabular-nums hover:bg-muted"
                        >
                          <Phone className="size-3.5 text-primary" /> {c.phone}
                        </a>
                      ) : (
                        <span className="flex-1 text-xs text-muted-foreground">مفيش تليفون</span>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant={on ? "default" : "outline"}
                        onClick={() => update({ supplierId: on ? "" : c.party_id })}
                      >
                        {on ? "إلغاء الاختيار" : "اختار"}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Step>

      {line.supplierId && (
        <>
          <Step
            n={2}
            title={editing ? "اكتب البرنامج زي ما الشركة قالت" : "البرنامج"}
            done={!editing && typedOk}
          >
            {editing ? (
              <div className="space-y-4 rounded-xl border bg-muted/20 p-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className="col-span-2">
                    <Label>اسم البرنامج</Label>
                    <Input
                      aria-label="اسم البرنامج"
                      maxLength={120}
                      placeholder={`${word} 15 يوم — اقتصادي`}
                      value={line.details["program"] ?? ""}
                      onChange={(e) =>
                        update({ details: { ...line.details, program: e.target.value } })
                      }
                    />
                  </label>
                  <label className="col-span-2 sm:col-span-1">
                    <Label>تاريخ السفر</Label>
                    <Input
                      type="date"
                      dir="ltr"
                      aria-label="تاريخ السفر"
                      min={todayIso()}
                      value={line.date}
                      onChange={(e) => update({ date: e.target.value })}
                    />
                  </label>
                </div>
                <ProgramEditor
                  f={f}
                  costWord="سعر الشركة"
                  onChange={(nf) => update({ extProgram: nf })}
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!typedOk && (
                    <span className="text-xs text-muted-foreground">
                      اكتب اسم البرنامج وسعر غرفة واحدة على الأقل
                    </span>
                  )}
                  <Button type="button" disabled={!typedOk} onClick={() => setEditing(false)}>
                    <Check className="size-4" /> اعرض البرنامج
                  </Button>
                </div>
              </div>
            ) : (
              <ProgramCard
                info={{
                  kind: line.kind,
                  title,
                  date: line.date || null,
                  currency: line.currency,
                  program,
                  supplierName: company?.name ?? "",
                  supplierPhone: company?.phone ?? null,
                }}
                onPick={() => setEditing(true)}
                action={{ label: "عدّل البرنامج", outline: true, icon: true }}
              />
            )}
          </Step>

          {!editing && (
            <PickSteps
              n0={3}
              prog={program}
              currency={line.currency}
              pick={pick}
              names={names}
              pax={pax}
              listId={`pil-names-${line.key}`}
              agreed={line.details["agreed_sell"] ?? ""}
              cost={pickPersons(pick) > 0 ? typedNum(line.cost) : null}
              onPick={(pk) =>
                update({ programPick: pk, seatNames: fitNames(names, pickPersons(pk), pax) })
              }
              onNames={(n) => update({ seatNames: n })}
              onAgreed={(v) => update({ details: { ...line.details, agreed_sell: v } })}
            />
          )}
        </>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <MapPin className="size-3.5" /> برامج شركتك نفسها سجّلها مرة واحدة في «العروض والباقات»
        وهتظهر هنا كبرامج جاهزة.
      </p>
    </div>
  );
}
