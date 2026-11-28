// The top of the outside hotel card («فندق خارجي»), the owner's design 2026-11-28: info banner, how we buy it (two
// cards), the hotel and stay in one box (name · city · address / arrival · nights · departure · meals / currency +
// «مش لاقي الفندق؟»), then the weekend days and «ملخص الإقامة». Looks only: the fields, rules and payload are the
// ones the card always had (`ExternalHotelLine`), the dates keep the nights when the arrival moves.
import { useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Building2,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  CircleHelp,
  Coins,
  Handshake,
  Info,
  MapPin,
  Moon,
  Utensils,
  BedDouble,
} from "lucide-react";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/inter/500.css";
import { cn } from "@/lib/utils";
import { MEAL_PLANS, addDays, nights as nightsOf, todayIso } from "@/features/operations/model";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { HotelNamePick, NewHotelContact, type NamePatch, type PickHotel } from "./HotelNamePick";
import { mealText, nightsWord, staySummary, WEEK_DAYS_FULL } from "./ext-hotel-head";
import type { ExternalHotelLine } from "./model";

const CSS = `
.vxh{--h-sec:color-mix(in oklab,var(--muted) 55%,transparent);--h-in:var(--background);--h-sel:color-mix(in oklab,var(--primary) 9%,var(--card));
--h-ban:color-mix(in oklab,var(--primary) 10%,var(--card));--h-line:var(--border);--h-act:var(--primary);--h-mint:var(--primary);
--h-on:var(--primary-foreground);--h-tx:var(--foreground);--h-tx2:var(--muted-foreground);--h-ph:var(--muted-foreground);--h-req:#dc2626;
font-family:"Cairo",var(--font-sans);color:var(--h-tx);display:grid;gap:24px}
.dark .vxh{--h-sec:#092D31;--h-in:#062428;--h-sel:#0B363A;--h-ban:#093840;--h-line:#31585C;--h-act:#2DE7D2;--h-mint:#3BCDBA;
--h-on:#041A1E;--h-tx:#F0F7F6;--h-tx2:#A5C1BF;--h-ph:#819F9D;--h-req:#F87171}
.dark .vx-card:has(.vxh){background:linear-gradient(135deg,#041A1E 0%,#052629 55%,#092D31 100%);border-color:#31585C;border-radius:24px}
.dark .vx-card:has(.vxh)>header{background:transparent;border-color:#31585C}
.dark .vx-card:has(.vxh)>header>span:first-child{background:#0B363A;color:#3BCDBA}
.vx-card:has(.vxh)>header h3{font-family:"Cairo",var(--font-sans);font-size:24px;font-weight:700}
.vx-card:has(.vxh)>div{padding:24px}
.vxh .vxh-in.pe-9{padding-inline-end:36px}
.vxh .ltr{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate}
.vxh-ban{display:flex;align-items:flex-start;gap:10px;border-radius:14px;background:var(--h-ban);padding:12px 16px;font-size:13px;line-height:1.7;color:var(--h-tx)}
.vxh-ban svg{flex:none;margin-top:2px;color:var(--h-mint)}
.vxh-h{font-size:20px;font-weight:700;margin:0 0 12px}
.vxh-ways{display:grid;gap:16px;grid-template-columns:1fr}
@media(min-width:640px){.vxh-ways{grid-template-columns:1fr 1fr}}
.vxh-way{display:flex;align-items:center;gap:14px;min-height:84px;border-radius:16px;border:1px solid var(--h-line);background:var(--h-in);padding:14px 18px;text-align:start;color:inherit;cursor:pointer;transition:border-color .15s,background .15s}
.vxh-way:hover{border-color:color-mix(in oklab,var(--h-act) 55%,var(--h-line))}
.vxh-way[aria-checked=true]{background:var(--h-sel);border:2px solid var(--h-act);padding:13px 17px}
.vxh-way .ic{display:grid;place-items:center;flex:none;width:48px;height:48px;border-radius:12px;background:var(--h-sec);color:var(--h-tx2)}
.vxh-way[aria-checked=true] .ic{background:color-mix(in oklab,var(--h-mint) 22%,transparent);color:var(--h-mint)}
.vxh-way .t{display:block;font-size:16px;font-weight:700}
.vxh-way .d{display:block;font-size:13px;color:var(--h-tx2)}
.vxh-way .dot{margin-inline-start:auto;display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:999px;border:2px solid var(--h-line)}
.vxh-way[aria-checked=true] .dot{background:var(--h-mint);border-color:var(--h-mint);color:var(--h-on)}
.vxh-sec{border-radius:20px;border:1px solid var(--h-line);background:var(--h-sec);padding:24px;display:grid;gap:16px}
.vxh-row{display:grid;gap:16px;grid-template-columns:1fr}
@media(min-width:640px){.vxh-row{grid-template-columns:1fr 1fr}}
@media(min-width:1024px){.vxh-r1{grid-template-columns:1.35fr 1fr 1.1fr}.vxh-r1.co{grid-template-columns:1.1fr 1.1fr 1fr 1fr}
.vxh-r2{grid-template-columns:1.05fr .8fr 1.05fr 1fr}.vxh-r3{grid-template-columns:minmax(0,1fr) minmax(0,2.4fr)}}
.vxh-lb{display:block;margin-bottom:6px;font-size:14px;font-weight:600;color:var(--h-tx)}
.vxh-lb b{color:var(--h-req)}
.vxh-f{position:relative}
.vxh-f>svg.i{position:absolute;inset-inline-start:14px;top:50%;translate:0 -50%;width:20px;height:20px;color:var(--h-tx2);pointer-events:none}
.vxh-f>svg.c{position:absolute;inset-inline-end:14px;top:50%;translate:0 -50%;width:18px;height:18px;color:var(--h-tx2);pointer-events:none}
.vxh .vxh-in{height:48px;width:100%;border-radius:12px;border:1px solid var(--h-line);background:var(--h-in);color:var(--h-tx);font-size:14px;font-weight:500;padding-inline:44px 14px;box-shadow:none;outline:none}
.vxh select.vxh-in{appearance:none;padding-inline-end:40px}
.vxh .vxh-in::placeholder{color:var(--h-ph)}
.vxh .vxh-in:focus-visible{border:2px solid var(--h-act);padding-inline-start:43px}
.vxh .vxh-in.plain{padding-inline-start:14px}
.vxh .vxh-in.plain:focus-visible{padding-inline-start:13px}
.vxh .vxh-in[type=date]::-webkit-calendar-picker-indicator{opacity:.7;cursor:pointer}
.dark .vxh .vxh-in[type=date]::-webkit-calendar-picker-indicator{filter:invert(1)}
.vxh-hint{margin-top:4px;font-size:13px;color:var(--h-tx2)}
.vxh-help{display:flex;flex-wrap:wrap;align-items:flex-start;gap:12px;border-radius:14px;border:1px solid var(--h-line);background:var(--h-in);padding:12px 16px;min-height:48px}
.vxh-help .tx{flex:1;min-width:12rem}
.vxh-help .tt{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:700}
.vxh-help .ds{font-size:13px;color:var(--h-tx2)}
.vxh-pill{margin-inline-start:auto;align-self:center;border-radius:999px;padding:3px 12px;font-size:12px;font-weight:700;border:1px solid var(--h-line);color:var(--h-tx2)}
.vxh-pill.on{background:var(--h-mint);border-color:var(--h-mint);color:var(--h-on)}
.vxh-pill.ok{border-color:color-mix(in oklab,var(--good) 55%,transparent);color:var(--good)}
.vxh-bottom{display:grid;gap:24px;grid-template-columns:1fr}
@media(min-width:1024px){.vxh-bottom{grid-template-columns:1.25fr 1fr}}
.vxh-card{border-radius:20px;border:1px solid var(--h-line);background:var(--h-sec);padding:20px 24px}
.vxh-ct{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:700;margin:0 0 16px}
.vxh-ct svg{color:var(--h-tx2)}
.vxh-days{display:flex;flex-wrap:wrap;gap:10px}
.vxh-day{display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 18px;border-radius:999px;border:1px solid var(--h-line);background:transparent;color:var(--h-tx);font-size:14px;font-weight:600;cursor:pointer}
.vxh-day:hover{border-color:var(--h-act)}
.vxh-day[aria-pressed=true]{background:var(--h-mint);border-color:var(--h-mint);color:var(--h-on)}
.vxh-day:focus-visible,.vxh-way:focus-visible{outline:2px solid var(--h-act);outline-offset:2px}
.vxh-sum{margin:0;border-radius:14px;border:1px solid var(--h-line);background:var(--h-in);overflow:hidden}
.vxh-sum div{display:flex;align-items:center;gap:10px;padding:10px 14px;font-size:14px}
.vxh-sum div+div{border-top:1px solid var(--h-line)}
.vxh-sum dt{display:flex;align-items:center;gap:8px;color:var(--h-tx2);font-weight:500}
.vxh-sum dt svg{width:18px;height:18px}
.vxh-sum dd{margin:0;margin-inline-start:auto;font-weight:600}
`;

type Company = { id: string; name: string };
type Currency = { code: string };

/** A field with its label, a leading icon and (for lists) a chevron. */
function Box({
  label,
  icon,
  chevron,
  hint,
  required,
  children,
}: {
  label: string;
  icon?: ReactNode;
  chevron?: boolean;
  hint?: string | undefined;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="vxh-lb">
        {label}
        {required && <b aria-hidden="true"> *</b>}
      </span>
      <span className="vxh-f block">
        {icon}
        {children}
        {chevron && <ChevronDown className="c" aria-hidden="true" />}
      </span>
      {hint && <span className="vxh-hint block">{hint}</span>}
    </label>
  );
}

const ic = (I: typeof MapPin) => <I className="i" aria-hidden="true" />;

export function ExternalHotelHead({
  line,
  set,
  hotels,
  companies,
  currencies,
  loading,
  nights,
  weekendNights,
  showDates,
  canRegister,
  weekendDefault,
}: {
  line: ExternalHotelLine;
  set: (p: Partial<ExternalHotelLine>) => void;
  hotels: readonly PickHotel[];
  companies: readonly Company[];
  currencies: readonly Currency[];
  loading: boolean;
  nights: number;
  weekendNights: number;
  /** the dates live here unless the card has periods (each period has its own) */
  showDates: boolean;
  canRegister: boolean;
  weekendDefault: readonly number[];
}) {
  const direct = line.channel === "direct";
  const n = nightsOf(line.checkIn, line.checkOut);
  // the nights typed as text so the field can be cleared while typing (same rule as the other date fields)
  const [typed, setTyped] = useState<string | null>(null);
  const sum = staySummary(line, nights, weekendNights);
  const weekend = line.weekendDays ?? [...weekendDefault];
  const isNew = direct && !line.hotelId && line.hotelName.trim().length > 0;
  const picked = direct && line.hotelId ? hotels.find((h) => h.id === line.hotelId) : undefined;
  const namePatch = (p: NamePatch) => set(p);

  return (
    <div className="vxh">
      <style>{CSS}</style>
      <p className="vxh-ban">
        <Info className="size-5" aria-hidden="true" />
        فندق مش متعاقدين معاه (قطاعي): اختار بنحجز منه مباشر ولا عن طريق شركة، واكتب سعر الليلة لكل غرفة.
        السيستم بيحسب الإجمالي، والحساب بيروح للفندق أو للشركة.
      </p>

      <fieldset>
        <legend className="vxh-h">بنحجز إزاي؟</legend>
        <div className="vxh-ways" role="radiogroup" aria-label="بنحجز إزاي؟">
          {(
            [
              ["direct", "مباشر مع الفندق", "بنتعامل مع الفندق نفسه — الحساب على الفندق", Building2],
              ["intermediary", "عن طريق وسيط", "شركة ماسكة الفندق — الحساب على الشركة", Handshake],
            ] as const
          ).map(([key, title, desc, I]) => {
            const on = line.channel === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={on}
                className="vxh-way"
                onClick={() =>
                  on
                    ? undefined
                    : set(
                        key === "direct"
                          ? { channel: "direct", supplierId: "" }
                          : { channel: "intermediary", hotelId: "" },
                      )
                }
              >
                <span className="ic">
                  <I className="size-6" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="t">{title}</span>
                  <span className="d">{desc}</span>
                </span>
                <span className="dot" aria-hidden="true">
                  {on && <Check className="size-4" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="vxh-sec">
        <div className={cn("vxh-row vxh-r1", !direct && "co")}>
          {direct ? (
            <HotelNamePick
              bare
              hotels={hotels}
              hotelId={line.hotelId}
              hotelName={line.hotelName}
              contactName={line.contactName}
              contactPhone={line.contactPhone}
              loading={loading}
              onChange={namePatch}
              labelClassName="vxh-lb"
              inputClassName="vxh-in"
              icon={<Building2 className="pointer-events-none absolute inset-y-0 start-3.5 z-10 my-auto size-5 text-[var(--h-tx2)]" aria-hidden="true" />}
            />
          ) : (
            <>
              <Box
                label="الشركة الوسيط"
                icon={ic(Handshake)}
                chevron
                required
                hint={
                  loading
                    ? "جارٍ التحميل…"
                    : companies.length
                      ? "الحساب بيروح لحساب الشركة دي"
                      : "مفيش شركات وسيط مسجلة لسه"
                }
              >
                <select
                  className="vxh-in"
                  value={line.supplierId}
                  onChange={(e) => set({ supplierId: e.target.value })}
                >
                  <option value="">اختار الشركة…</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Box>
              <Box label="اسم الفندق" icon={ic(Building2)} required>
                <input
                  className="vxh-in"
                  value={line.hotelName}
                  maxLength={150}
                  placeholder="اسم الفندق زي ما الشركة كاتباه"
                  onChange={(e) => set({ hotelName: e.target.value })}
                />
              </Box>
            </>
          )}
          <Box label="المدينة" icon={ic(MapPin)}>
            <input
              className="vxh-in"
              value={line.city}
              maxLength={80}
              placeholder="مثلًا: الغردقة"
              onChange={(e) => set({ city: e.target.value })}
            />
          </Box>
          <Box label="المكان / العنوان" icon={ic(MapPin)}>
            <input
              className="vxh-in"
              value={line.address}
              maxLength={300}
              placeholder="مثلًا: طريق الجونة، جنب المارينا"
              onChange={(e) => set({ address: e.target.value })}
            />
          </Box>
        </div>

        <div className={cn("vxh-row", showDates && "vxh-r2")}>
          {showDates && (
            <>
              <Box label="الوصول" icon={ic(CalendarDays)}>
                <input
                  className="vxh-in ltr"
                  type="date"
                  value={line.checkIn}
                  min={todayIso()}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) return;
                    // moving the arrival keeps the number of nights
                    set({ checkIn: v, checkOut: addDays(v, n > 0 ? n : 1) });
                  }}
                />
              </Box>
              <Box label="الليالي" icon={ic(Moon)}>
                <input
                  className="vxh-in ltr"
                  aria-label="عدد الليالي"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={60}
                  value={typed ?? (n > 0 ? String(n) : "")}
                  onChange={(e) => {
                    setTyped(e.target.value);
                    const k = Math.floor(Number(e.target.value));
                    if (k >= 1 && k <= 60) set({ checkOut: addDays(line.checkIn, k) });
                  }}
                  onBlur={() => setTyped(null)}
                />
              </Box>
              <Box
                label="المغادرة"
                icon={ic(CalendarDays)}
                hint={n > 0 ? undefined : "تاريخ غير صالح"}
              >
                <input
                  className="vxh-in ltr"
                  type="date"
                  value={line.checkOut}
                  min={addDays(line.checkIn, 1)}
                  onChange={(e) => {
                    setTyped(null);
                    set({ checkOut: e.target.value });
                  }}
                />
              </Box>
            </>
          )}
          <Box label="الوجبات" icon={ic(Utensils)} chevron>
            <select
              className="vxh-in"
              value={line.meal}
              onChange={(e) => set({ meal: e.target.value })}
            >
              {(Object.keys(MEAL_PLANS) as (keyof typeof MEAL_PLANS)[]).map((m) => (
                <option key={m || "none"} value={m}>
                  {mealText(m)}
                </option>
              ))}
            </select>
          </Box>
        </div>

        <div className="vxh-row vxh-r3">
          <Box label="العملة" icon={ic(Coins)} chevron>
            <select
              className="vxh-in ltr"
              value={line.currency}
              onChange={(e) => set({ currency: e.target.value })}
            >
              {(currencies.length ? currencies : [{ code: "EGP" }]).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          </Box>
          <div className="self-end">
            {direct ? (
              <div className="vxh-help" aria-live="polite">
                <div className="tx">
                  {isNew ? (
                    <>
                      <p className="tt">
                        <Building2 className="size-5 text-warn" aria-hidden="true" /> فندق جديد
                      </p>
                      <p className="ds">
                        هيتسجل عندنا كمورد أول ما تحجز، والحسابات وكشف الوصول هيمشوا عليه. باقي بياناته
                        تكمّلها بعدين من صفحة الفندق.
                      </p>
                      <div className="mt-3">
                        <NewHotelContact
                          contactName={line.contactName}
                          contactPhone={line.contactPhone}
                          onChange={namePatch}
                          labelClassName="vxh-lb"
                          inputClassName="vxh-in plain"
                        />
                      </div>
                    </>
                  ) : picked ? (
                    <>
                      <p className="tt">
                        <BadgeCheck className="size-5 text-good" aria-hidden="true" /> متسجل عندنا
                        {picked.city ? ` — ${picked.city}` : ""}
                      </p>
                      <p className="ds">الحساب بيروح لحساب الفندق ده كمورد.</p>
                    </>
                  ) : (
                    <>
                      <p className="tt">
                        <CircleHelp className="size-5 text-[var(--h-tx2)]" aria-hidden="true" /> مش
                        لاقي الفندق؟
                      </p>
                      <p className="ds">
                        اكتب اسمه في «اسم الفندق» زي ما هو، وهيتسجل لوحده كمورد جديد أول ما تحجز.
                      </p>
                    </>
                  )}
                </div>
                <span className={cn("vxh-pill", isNew && "on", picked && "ok")}>
                  {isNew ? "جديد" : picked ? "متسجل" : "متسجل أو جديد"}
                </span>
              </div>
            ) : (
              <div className="vxh-help">
                <div className="tx">
                  <p className="tt">
                    <CircleHelp className="size-5 text-[var(--h-tx2)]" aria-hidden="true" /> مش لاقي
                    الشركة؟
                  </p>
                  <p className="ds">
                    ضيفها من هنا وتتختار على طول
                    {canRegister && (
                      <>
                        ، أو{" "}
                        <a
                          href="/add-supplier?type=agent"
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-[var(--h-mint)] underline-offset-2 hover:underline"
                        >
                          سجّلها كاملة في تبويب جديد
                        </a>{" "}
                        وارجع اختارها
                      </>
                    )}
                    .
                  </p>
                </div>
                <QuickAddCompany
                  offer="agent"
                  onAdded={(id) => set({ supplierId: id })}
                  className="self-center"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="vxh-bottom">
        <section className="vxh-card" aria-label="أيام الويك إند">
          <h4 className="vxh-ct">
            <CalendarRange className="size-6" aria-hidden="true" /> أيام الويك إند في الفندق ده
          </h4>
          <div className="vxh-days" role="group" aria-label="أيام الويك إند">
            {WEEK_DAYS_FULL.map(([d, name]) => {
              const on = weekend.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  className="vxh-day"
                  onClick={() =>
                    set({
                      weekendDays: on ? weekend.filter((x) => x !== d) : [...weekend, d].sort(),
                    })
                  }
                >
                  {on && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
                  {name}
                </button>
              );
            })}
          </div>
          <p className="vxh-hint mt-4">
            ليلة اليوم المختار تتحسب بسعر الويك إند. لو الويك إند بنفس السعر سيب خاناته فاضية.
          </p>
        </section>

        <section className="vxh-card" aria-label="ملخص الإقامة">
          <h4 className="vxh-ct">
            <BedDouble className="size-6" aria-hidden="true" /> ملخص الإقامة
          </h4>
          <dl className="vxh-sum">
            <div>
              <dt>
                <Moon aria-hidden="true" /> عدد الليالي
              </dt>
              <dd>{sum.nights ? nightsWord(sum.nights) : "—"}</dd>
            </div>
            <div>
              <dt>
                <CalendarDays aria-hidden="true" /> فترة الإقامة
              </dt>
              <dd className="ltr">{sum.period || "—"}</dd>
            </div>
            <div>
              <dt>
                <Utensils aria-hidden="true" /> الوجبات
              </dt>
              <dd>{sum.meal}</dd>
            </div>
            <div>
              <dt>
                <Coins aria-hidden="true" /> العملة
              </dt>
              <dd className="ltr">{sum.currency}</dd>
            </div>
            <div>
              <dt>
                <CalendarRange aria-hidden="true" /> الليالي العادية
              </dt>
              <dd>{sum.nights ? sum.regular : "—"}</dd>
            </div>
            <div>
              <dt>
                <CalendarRange aria-hidden="true" /> ليالي الويك إند
              </dt>
              <dd>{sum.nights ? sum.weekend : "—"}</dd>
            </div>
          </dl>
          {!sum.nights && <p className="vxh-hint mt-2">حدد الوصول والمغادرة.</p>}
        </section>
      </div>
    </div>
  );
}
