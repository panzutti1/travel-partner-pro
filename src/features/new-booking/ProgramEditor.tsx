// Editor for an umrah/hajj program, laid out like the flyers: duration, route, what's included,
// hotel options (stays per city) with a price per person for each room, children, papers, notes.
import { Building2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TextAreaField } from "@/features/master-data/components";
import {
  INCLUDES,
  ROOM_KINDS,
  ROOM_LABEL,
  type Program,
  type ProgramCost,
  type ProgramForm,
  type RoomKind,
  type StayExtra,
  webForm,
  webPayload,
} from "./program";
import { Label } from "./trip-parts";

type Money = Record<RoomKind, string>;
export type { ProgramForm };

let seq = 1;
const blankMoney = (): Money => ({ double: "", triple: "", quad: "" });
const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export const newOption = (): ProgramForm["options"][number] => ({
  key: seq++,
  name: "",
  stays: [
    { city: "مكة المكرمة", nights: "", hotel: "", note: "" },
    { city: "المدينة المنورة", nights: "", hotel: "", note: "" },
  ],
  price: blankMoney(),
  cost: blankMoney(),
});

export function programForm(p: Program | null, c: ProgramCost | null): ProgramForm {
  if (!p)
    return {
      days: "",
      nights: "",
      route: "القاهرة ← جدة ← المدينة ← القاهرة",
      airline: "",
      includes: ["تذكرة طيران", "إقامة فندقية", "نقل", "مزارات", "إشراف", "تأشيرة + باركود"],
      papers: "جواز سفر صالح لمدة لا تقل عن 6 أشهر من تاريخ السفر\nصورة خلفية بيضاء",
      notes: "",
      child_age: "",
      child_price: "",
      child_cost: "",
      infant_price: "",
      infant_cost: "",
      options: [newOption()],
      web: webForm(undefined),
    };
  return {
    web: webForm(p.web),
    days: s(p.days || null),
    nights: s(p.nights || null),
    route: p.route,
    airline: p.airline,
    includes: p.includes,
    papers: p.papers.join("\n"),
    notes: p.notes,
    child_age: p.child_age,
    child_price: s(p.child_price),
    child_cost: s(c?.child),
    infant_price: s(p.infant_price),
    infant_cost: s(c?.infant),
    options: p.options.map((o, i) => ({
      key: seq++,
      name: o.name,
      stays: o.stays.map((x) => ({
        city: x.city,
        nights: s(x.nights),
        hotel: x.hotel,
        note: x.note,
        extra: cleanExtra(x),
      })),
      price: { double: s(o.prices.double), triple: s(o.prices.triple), quad: s(o.prices.quad) },
      cost: {
        double: s(c?.options[i]?.double),
        triple: s(c?.options[i]?.triple),
        quad: s(c?.options[i]?.quad),
      },
    })),
  };
}

const num = (v: string) => (v.trim() === "" ? null : Number(v));

function cleanExtra(e: StayExtra | undefined): StayExtra {
  const o: StayExtra = {};
  if (!e) return o;
  if (e.stars && e.stars >= 1 && e.stars <= 7) o.stars = e.stars;
  if (e.distance?.trim()) o.distance = e.distance.trim();
  if (e.meals?.trim()) o.meals = e.meals.trim();
  if (e.photo) o.photo = e.photo;
  return o;
}

/** Form → payload; throws an Arabic message on the first problem. */
export function programPayload(f: ProgramForm): { program: Program; program_cost: ProgramCost } {
  if (f.options.length === 0) throw new Error("أضف اختيار فنادق واحد على الأقل");
  const program: Program = {
    days: Number(f.days) || 0,
    nights: Number(f.nights) || 0,
    route: f.route.trim(),
    airline: f.airline.trim(),
    includes: f.includes,
    papers: f.papers
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    notes: f.notes.trim(),
    child_age: f.child_age.trim(),
    child_price: num(f.child_price),
    infant_price: num(f.infant_price),
    options: f.options.map((o, i) => {
      const prices: Program["options"][number]["prices"] = {};
      for (const k of ROOM_KINDS) {
        const v = num(o.price[k]);
        if (v !== null && v > 0) prices[k] = v;
      }
      if (Object.keys(prices).length === 0)
        throw new Error(`اختيار ${i + 1}: اكتب سعر غرفة واحدة على الأقل`);
      return {
        name: o.name.trim(),
        stays: o.stays
          .filter((x) => x.city.trim() || x.hotel.trim())
          .map((x) => ({
            city: x.city.trim(),
            nights: Number(x.nights) || 0,
            hotel: x.hotel.trim(),
            note: x.note.trim(),
            ...cleanExtra(x.extra),
          })),
        prices,
      };
    }),
  };
  const web = f.web ? webPayload(f.web) : undefined;
  if (web) program.web = web;
  const program_cost: ProgramCost = {
    options: f.options.map((o, i) => {
      const out: Partial<Record<RoomKind, number>> = {};
      for (const k of ROOM_KINDS) {
        if (num(o.price[k]) === null) continue;
        const v = num(o.cost[k]);
        if (v === null) throw new Error(`اختيار ${i + 1}: اكتب تكلفة ${ROOM_LABEL[k]}`);
        out[k] = v;
      }
      return out;
    }),
  };
  if (program.child_price !== null) program_cost.child = num(f.child_cost) ?? 0;
  if (program.infant_price !== null) program_cost.infant = num(f.infant_cost) ?? 0;
  return { program, program_cost };
}

const small = "h-8 text-sm";

export function ProgramEditor({
  f,
  onChange,
  costWord = "التكلفة",
}: {
  f: ProgramForm;
  onChange: (f: ProgramForm) => void;
  /** «التكلفة» for our programs, «سعر الشركة» for another company's */
  costWord?: string;
}) {
  const set = (p: Partial<ProgramForm>) => onChange({ ...f, ...p });
  const setOpt = (i: number, p: Partial<ProgramForm["options"][number]>) =>
    set({ options: f.options.map((o, j) => (j === i ? { ...o, ...p } : o)) });
  const text = (k: keyof ProgramForm, label: string, ph = "", ltr = false) => (
    <label>
      <Label>{label}</Label>
      <Input
        aria-label={label}
        dir={ltr ? "ltr" : undefined}
        className={small}
        placeholder={ph}
        value={f[k] as string}
        onChange={(e) => set({ [k]: e.target.value } as Partial<ProgramForm>)}
      />
    </label>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {text("days", "عدد الأيام", "15", true)}
        {text("nights", "عدد الليالي", "14", true)}
        <div className="col-span-2">{text("airline", "الطيران", "مصر للطيران")}</div>
        <div className="col-span-2 sm:col-span-4">
          {text("route", "خط السير", "القاهرة ← جدة ← المدينة ← القاهرة")}
        </div>
      </div>

      <div>
        <Label>البرنامج بيشمل</Label>
        <div className="flex flex-wrap gap-1.5">
          {INCLUDES.map((x) => {
            const on = f.includes.includes(x);
            return (
              <button
                key={x}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set({ includes: on ? f.includes.filter((y) => y !== x) : [...f.includes, x] })
                }
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs transition-colors",
                  on
                    ? "border-teal-500/50 bg-teal-500/12 text-teal-800 dark:text-teal-200"
                    : "hover:bg-muted",
                )}
              >
                {x}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">اختيارات الفنادق والأسعار (للفرد في الغرفة)</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => set({ options: [...f.options, newOption()] })}
          >
            <Plus className="size-4" /> اختيار فنادق
          </Button>
        </div>
        {f.options.map((o, i) => (
          <div key={o.key} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <span className="grid size-7 place-items-center rounded-md bg-teal-500/12 text-xs font-bold text-teal-800 dark:text-teal-200">
                {i + 1}
              </span>
              <Input
                aria-label={`اسم الاختيار ${i + 1}`}
                className={cn(small, "flex-1")}
                placeholder="اسم الاختيار (مثلًا: اقتصادي — منازل العين)"
                value={o.name}
                onChange={(e) => setOpt(i, { name: e.target.value })}
              />
              {f.options.length > 1 && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-bad"
                  aria-label={`شيل الاختيار ${i + 1}`}
                  onClick={() => set({ options: f.options.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
            {o.stays.map((st, j) => (
              <div
                key={j}
                className="grid grid-cols-[minmax(0,1fr)_4rem] gap-1.5 sm:grid-cols-[9rem_4rem_minmax(0,1fr)_minmax(0,1fr)_2rem]"
              >
                <Input
                  aria-label="المدينة"
                  className={small}
                  value={st.city}
                  placeholder="المدينة"
                  onChange={(e) =>
                    setOpt(i, {
                      stays: o.stays.map((x, k) => (k === j ? { ...x, city: e.target.value } : x)),
                    })
                  }
                />
                <Input
                  aria-label="ليالي"
                  dir="ltr"
                  inputMode="numeric"
                  className={small}
                  value={st.nights}
                  placeholder="ليالي"
                  onChange={(e) =>
                    setOpt(i, {
                      stays: o.stays.map((x, k) =>
                        k === j ? { ...x, nights: e.target.value } : x,
                      ),
                    })
                  }
                />
                <label className="relative col-span-2 block sm:col-span-1">
                  <Building2 className="pointer-events-none absolute end-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label="الفندق"
                    className={cn(small, "pe-7")}
                    value={st.hotel}
                    placeholder="الفندق"
                    onChange={(e) =>
                      setOpt(i, {
                        stays: o.stays.map((x, k) =>
                          k === j ? { ...x, hotel: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <Input
                  aria-label="ملاحظة"
                  className={cn(small, "col-span-2 sm:col-span-1")}
                  value={st.note}
                  placeholder="ملاحظة (بالباص، مشي…)"
                  onChange={(e) =>
                    setOpt(i, {
                      stays: o.stays.map((x, k) => (k === j ? { ...x, note: e.target.value } : x)),
                    })
                  }
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="hidden size-8 text-muted-foreground sm:inline-flex"
                  aria-label="شيل الإقامة"
                  onClick={() => setOpt(i, { stays: o.stays.filter((_, k) => k !== j) })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() =>
                setOpt(i, { stays: [...o.stays, { city: "", nights: "", hotel: "", note: "" }] })
              }
            >
              <Plus className="size-3.5" /> إقامة
            </Button>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="py-1 text-start font-medium" />
                  {ROOM_KINDS.map((k) => (
                    <th key={k} className="py-1 text-start font-medium">
                      {ROOM_LABEL[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(["price", "cost"] as const).map((row) => (
                  <tr key={row}>
                    <td className="pe-2 text-xs text-muted-foreground">
                      {row === "price" ? "سعر البيع" : costWord}
                    </td>
                    {ROOM_KINDS.map((k) => (
                      <td key={k} className="p-0.5">
                        <Input
                          aria-label={`${row === "price" ? "سعر" : "تكلفة"} ${ROOM_LABEL[k]} ${i + 1}`}
                          type="number"
                          dir="ltr"
                          min={0}
                          className={cn(small, "tabular-nums")}
                          value={o[row][k]}
                          onChange={(e) => setOpt(i, { [row]: { ...o[row], [k]: e.target.value } })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-5">
        {text("child_age", "سن الطفل", "2 – 11.9")}
        {text("child_price", "سعر الطفل", "", true)}
        {text("child_cost", `${costWord} (طفل)`, "", true)}
        {text("infant_price", "سعر الرضيع (0–2)", "", true)}
        {text("infant_cost", `${costWord} (رضيع)`, "", true)}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextAreaField
          label="الأوراق المطلوبة (سطر لكل ورقة)"
          rows={3}
          value={f.papers}
          onChange={(e) => set({ papers: e.target.value })}
        />
        <TextAreaField
          label="ملاحظات البرنامج"
          rows={3}
          value={f.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </div>
    </div>
  );
}
