import { useState } from "react";
import { useAction, useRows } from "@/lib/data";
import { MEAL_PLANS } from "@/lib/types";
import { addDays, nightsBetween, todayISO } from "@/lib/format";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export type PriceRequestDraft = {
  hotel_id: string;
  destination: string;
  check_in: string;
  check_out: string;
  room_type: string;
  meal_plan: string;
  rooms: number;
  adults: number;
  children: number;
  client_id: string;
  requirements: string;
  expected_volume: string;
  response_deadline: string;
  notes: string;
};

export function NewPriceRequestDialog({
  initial,
  onClose,
}: {
  initial?: Partial<PriceRequestDraft>;
  onClose: () => void;
}) {
  const hotels = useRows<{ id: string; name: string; destination: string }>("hotels", "hotels", "select=id,name,destination&status=eq.active&order=name");
  const clients = useRows<{ id: string; name: string }>("clients", "clients", "select=id,name&status=eq.active&order=name");
  const [f, setF] = useState<PriceRequestDraft>({
    hotel_id: "",
    destination: "",
    check_in: addDays(todayISO(), 7),
    check_out: addDays(todayISO(), 10),
    room_type: "",
    meal_plan: "BB",
    rooms: 1,
    adults: 2,
    children: 0,
    client_id: "",
    requirements: "",
    expected_volume: "",
    response_deadline: addDays(todayISO(), 1),
    notes: "",
    ...initial,
  });
  const set = (k: keyof PriceRequestDraft, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const create = useAction<{ p: PriceRequestDraft }>("create_price_request", {
    success: "Request sent to the pricing team. You'll be notified when the price is ready.",
    refresh: ["requests"],
    onDone: onClose,
  });
  const nights = nightsBetween(f.check_in, f.check_out);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Request a special price"
      description="For a hotel or dates without an active rate. The pricing team replies with cost, minimum price and validity."
      submitLabel="Send to pricing team"
      busy={create.isPending}
      onSubmit={() => create.mutate({ p: f })}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Hotel" value={f.hotel_id} onChange={(e) => set("hotel_id", e.target.value)} hint="Leave empty to ask for options in a destination">
          <option value="">Any hotel in the destination</option>
          {(hotels.data ?? []).map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} — {h.destination}
            </option>
          ))}
        </SelectField>
        <TextField label="Destination" value={f.destination} onChange={(e) => set("destination", e.target.value)} required={!f.hotel_id} placeholder="Hurghada" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Check-in" type="date" value={f.check_in} onChange={(e) => set("check_in", e.target.value)} required />
        <TextField label="Check-out" type="date" value={f.check_out} onChange={(e) => set("check_out", e.target.value)} required />
        <Field label="Nights">
          <div className="tabular flex h-9 items-center text-sm">{nights > 0 ? nights : "—"}</div>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <TextField label="Room type" value={f.room_type} onChange={(e) => set("room_type", e.target.value)} required placeholder="Family room" />
        <SelectField label="Meal plan" value={f.meal_plan} onChange={(e) => set("meal_plan", e.target.value)}>
          {MEAL_PLANS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Rooms" type="number" min={1} value={f.rooms} onChange={(e) => set("rooms", Number(e.target.value))} />
        <TextField label="Adults" type="number" min={0} value={f.adults} onChange={(e) => set("adults", Number(e.target.value))} />
        <TextField label="Children" type="number" min={0} value={f.children} onChange={(e) => set("children", Number(e.target.value))} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField label="For client" value={f.client_id} onChange={(e) => set("client_id", e.target.value)}>
          <option value="">Not decided</option>
          {(clients.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <TextField label="Expected volume" value={f.expected_volume} onChange={(e) => set("expected_volume", e.target.value)} placeholder="e.g. 20 room-nights" />
        <TextField label="Need an answer by" type="date" value={f.response_deadline} onChange={(e) => set("response_deadline", e.target.value)} />
      </div>
      <Field label="Customer requirements">
        <Textarea rows={2} value={f.requirements} onChange={(e) => set("requirements", e.target.value)} placeholder="Sea view, connecting rooms, late check-out…" />
      </Field>
    </FormDialog>
  );
}
