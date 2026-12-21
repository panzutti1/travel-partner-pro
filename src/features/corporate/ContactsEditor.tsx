// Manage the contact cards shown in the Corporate portal.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, LoaderCircle, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { corpContactsQuery, corpKeys, saveContacts } from "./api";
import { KIND_LABEL, waDigits, type Contact, type ContactKind } from "./model";

const KINDS: ContactKind[] = ["reservation", "management", "financial"];

export function ContactsEditor() {
  const q = useQuery(corpContactsQuery);
  const qc = useQueryClient();
  const [rows, setRows] = useState<Contact[]>([]);
  const [busy, setBusy] = useState(false);
  const saved = useMemo(() => JSON.stringify(q.data?.contacts ?? []), [q.data]);
  useEffect(() => setRows(q.data?.contacts.map((c) => ({ ...c })) ?? []), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(rows) !== saved;
  const dest = new Map((q.data?.destinations ?? []).map((d) => [d.id, d.name]));
  const hotels = new Map((q.data?.hotels ?? []).map((h) => [h.id, h.name]));

  const set = (i: number, p: Partial<Contact>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, d: number) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const n = [...rs];
      [n[i], n[j]] = [n[j]!, n[i]!];
      return n;
    });
  const bad = rows.findIndex((r) => !r.name.trim() || !waDigits(r.phone));

  const save = async () => {
    if (bad >= 0) {
      toast.error(`السطر ${bad + 1}: اكتب الاسم ورقم موبايل صحيح`);
      return;
    }
    setBusy(true);
    try {
      await saveContacts(rows.map((r) => ({ ...r, whatsapp: waDigits(r.phone) })));
      await qc.invalidateQueries({ queryKey: corpKeys.contacts });
      toast.success("أرقام التواصل اتحفظت — بتظهر على موقع الشركات على طول");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (q.isLoading) return <p className="text-sm text-muted-foreground">بيحمّل…</p>;
  if (q.isError) return <p className="text-sm text-red-600">{(q.error as Error).message}</p>;

  return (
    <div className="space-y-4">
      {KINDS.map((k) => (
        <div key={k} className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{KIND_LABEL[k]}</h3>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setRows((rs) => [
                  ...rs,
                  {
                    kind: k,
                    name: "",
                    phone: "",
                    whatsapp: "",
                    note: "",
                    show_on_site: k === "reservation",
                    destinations: [],
                    hotels: [],
                  },
                ])
              }
            >
              <Plus className="size-4" /> إضافة
            </Button>
          </div>
          {k === "reservation" && (
            <p className="text-xs text-muted-foreground">
              الأسماء اللي عليها علامة «يظهر على الموقع» بتظهر في Reservation Team فوق دعم الشركات.
            </p>
          )}
          {k !== "reservation" && (
            <p className="text-xs text-muted-foreground">
              بيظهروا في القائمة الجانبية لموقع الشركات بالاسم والرقم.
            </p>
          )}
          <div className="space-y-2">
            {rows.map((r, i) =>
              r.kind !== k ? null : (
                <div
                  key={r.id ?? `n${i}`}
                  className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1.2fr_1fr_1fr_auto]"
                >
                  <Input
                    aria-label="الاسم"
                    placeholder="الاسم"
                    value={r.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                  />
                  <Input
                    aria-label="الموبايل"
                    dir="ltr"
                    inputMode="tel"
                    placeholder="010 12345678"
                    value={r.phone}
                    onChange={(e) => set(i, { phone: e.target.value })}
                    className={cn(r.phone && !waDigits(r.phone) && "border-red-500")}
                  />
                  <Input
                    aria-label={k === "reservation" ? "التخصص الظاهر" : "ملاحظة"}
                    placeholder={k === "reservation" ? "المنطقة أو مجموعة الفنادق" : "ملاحظة"}
                    value={r.note}
                    onChange={(e) => set(i, { note: e.target.value })}
                  />
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      title="لفوق"
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      title="لتحت"
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-red-600"
                      title="شيل"
                      onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  {k === "reservation" && (
                    <div className="flex flex-wrap gap-2 sm:col-span-4">
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={r.show_on_site ?? false}
                          onChange={(e) => set(i, { show_on_site: e.target.checked })}
                        />
                        يظهر على الموقع
                      </label>
                      <Pick
                        label="المناطق"
                        options={q.data!.destinations}
                        value={r.destinations}
                        onChange={(v) => set(i, { destinations: v })}
                      />
                      <Pick
                        label="فنادق بعينها"
                        options={q.data!.hotels}
                        value={r.hotels}
                        onChange={(v) => set(i, { hotels: v })}
                      />
                      <span className="self-center text-xs text-muted-foreground">
                        {[
                          ...r.destinations.map((d) => dest.get(d)),
                          ...r.hotels.map((h) => hotels.get(h)),
                        ]
                          .filter(Boolean)
                          .join(" · ") || "مش مربوط بمنطقة أو فندق"}
                      </span>
                    </div>
                  )}
                </div>
              ),
            )}
          </div>
        </div>
      ))}
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          disabled={!dirty || busy}
          onClick={() => setRows(JSON.parse(saved) as Contact[])}
        >
          <RotateCcw className="size-4" /> تراجع
        </Button>
        <Button disabled={!dirty || busy} onClick={() => void save()}>
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
          حفظ أرقام التواصل
        </Button>
      </div>
    </div>
  );
}

function Pick({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: string; name: string }[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [t, setT] = useState("");
  const shown = options.filter((o) => !t || o.name.includes(t));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          {label} {value.length ? `(${value.length})` : ""}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2">
        <Input
          value={t}
          onChange={(e) => setT(e.target.value)}
          placeholder="بحث…"
          className="mb-2 h-8"
        />
        <div className="max-h-64 space-y-0.5 overflow-y-auto">
          {shown.map((o) => {
            const on = value.includes(o.id);
            return (
              <label
                key={o.id}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted"
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
                />
                {o.name}
              </label>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
