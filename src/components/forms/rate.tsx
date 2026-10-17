import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, TextField } from "@/components/app/ui";
import { MEAL_PLANS } from "@/lib/types";
import { PRICING_UNIT, num } from "@/lib/format";

export type RateFields = {
  id?: string;
  hotel_id: string;
  room_type: string;
  meal_plan: string;
  occupancy: number;
  pricing_unit: string;
  supplier_cost: string;
  extra_charges: string;
  min_sell_price: string;
  currency: string;
  valid_from: string;
  valid_to: string;
  cancellation_terms: string;
  taxes_note: string;
  notes: string;
  priority: number;
  supplier_quote_ref: string;
};

export function emptyRate(partial: Partial<RateFields> = {}): RateFields {
  return {
    hotel_id: "",
    room_type: "",
    meal_plan: "BB",
    occupancy: 2,
    pricing_unit: "per_room_night",
    supplier_cost: "",
    extra_charges: "0",
    min_sell_price: "",
    currency: "EGP",
    valid_from: "",
    valid_to: "",
    cancellation_terms: "",
    taxes_note: "",
    notes: "",
    priority: 0,
    supplier_quote_ref: "",
    ...partial,
  };
}

/** Rate fields. Shows the floor margin live so pricing sees what sales can earn at minimum. */
export function RateFieldsEditor({
  value,
  onChange,
  hotels,
  lockHotelRoom,
}: {
  value: RateFields;
  onChange: (v: RateFields) => void;
  hotels: { id: string; name: string; destination: string }[];
  lockHotelRoom?: boolean;
}) {
  const set = (k: keyof RateFields, v: unknown) => onChange({ ...value, [k]: v });
  const cost = Number(value.supplier_cost || 0) + Number(value.extra_charges || 0);
  const min = Number(value.min_sell_price || 0);
  const floorMargin = min - cost;
  const [showMore, setShowMore] = useState(!!(value.cancellation_terms || value.taxes_note || value.notes));
  return (
    <>
      <SelectField
        label="Hotel"
        value={value.hotel_id}
        onChange={(e) => set("hotel_id", e.target.value)}
        required
        disabled={lockHotelRoom && !!value.hotel_id}
      >
        <option value="">Choose a hotel</option>
        {hotels.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name} — {h.destination}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Room type" value={value.room_type} onChange={(e) => set("room_type", e.target.value)} required placeholder="Double sea view" />
        <SelectField label="Meal plan" value={value.meal_plan} onChange={(e) => set("meal_plan", e.target.value)}>
          {MEAL_PLANS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </SelectField>
        <TextField label="Occupancy (guests)" type="number" min={1} value={value.occupancy} onChange={(e) => set("occupancy", Number(e.target.value))} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Price is" value={value.pricing_unit} onChange={(e) => set("pricing_unit", e.target.value)}>
          {Object.entries(PRICING_UNIT).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </SelectField>
        <SelectField label="Currency" value={value.currency} onChange={(e) => set("currency", e.target.value)}>
          <option value="EGP">EGP</option>
          <option value="USD">USD</option>
          <option value="EUR">EUR</option>
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Hotel cost" type="number" step="0.01" min={0} value={value.supplier_cost} onChange={(e) => set("supplier_cost", e.target.value)} required />
        <TextField label="Extra charges" type="number" step="0.01" min={0} value={value.extra_charges} onChange={(e) => set("extra_charges", e.target.value)} hint="Fees or taxes we pay on top" />
        <TextField label="Minimum selling price" type="number" step="0.01" min={0} value={value.min_sell_price} onChange={(e) => set("min_sell_price", e.target.value)} required />
      </div>
      <p className={floorMargin < 0 ? "text-sm text-bad" : "text-sm text-muted-foreground"}>
        {floorMargin < 0
          ? "The minimum price is below cost. Raise it to at least the cost plus extra charges."
          : `Selling at the minimum earns ${num(floorMargin)} ${value.currency} per unit.`}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Valid from" type="date" value={value.valid_from} onChange={(e) => set("valid_from", e.target.value)} required />
        <TextField label="Valid to (last night)" type="date" value={value.valid_to} onChange={(e) => set("valid_to", e.target.value)} required />
        <TextField label="Supplier quote ref." value={value.supplier_quote_ref} onChange={(e) => set("supplier_quote_ref", e.target.value)} />
      </div>
      {!showMore ? (
        <button type="button" className="text-sm text-primary hover:underline" onClick={() => setShowMore(true)}>
          Add cancellation terms, taxes and notes
        </button>
      ) : (
        <>
          <Field label="Cancellation terms">
            <Textarea rows={2} value={value.cancellation_terms} onChange={(e) => set("cancellation_terms", e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <TextField label="Taxes included" value={value.taxes_note} onChange={(e) => set("taxes_note", e.target.value)} placeholder="e.g. 14% VAT and service included" />
            <TextField label="Priority" type="number" value={value.priority} onChange={(e) => set("priority", Number(e.target.value))} hint="Higher wins on overlap" />
          </div>
          <Field label="Internal notes">
            <Textarea rows={2} value={value.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </>
      )}
    </>
  );
}
