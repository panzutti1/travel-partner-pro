// The optional data of a new customer (owner 2026-11-19): numbers, e-mail, address; for a company / an
// authority also its legal name, tax / CR numbers, the person we deal with and «المدير العام · مسؤول الحجوزات ·
// المحاسب» (owner 2026-11-30).
import { TextField } from "@/components/app/ui";
import { TextAreaField } from "@/features/master-data/components";
import type { CustomerKind } from "@/features/new-booking/api";
import { extraKeys, type CustomerExtra } from "./create";
import { KeyContactsFields } from "./KeyContacts";

export function CustomerExtraFields({
  kind,
  value,
  onChange,
}: {
  kind: CustomerKind;
  value: CustomerExtra;
  onChange: (v: CustomerExtra) => void;
}) {
  const set = (k: keyof CustomerExtra) => (e: { target: { value: string } }) =>
    onChange({ ...value, [k]: e.target.value });
  const org = kind !== "individual";
  const who = kind === "authority" ? "الهيئة" : "الشركة";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="رقم تاني / واتساب"
          value={value.phone2}
          onChange={set("phone2")}
          maxLength={40}
          inputMode="tel"
          dir="ltr"
          placeholder="01xxxxxxxxx"
        />
        <TextField
          label="الإيميل"
          type="email"
          value={value.email}
          onChange={set("email")}
          maxLength={200}
          dir="ltr"
          placeholder="name@example.com"
        />
      </div>
      <TextField
        label="العنوان"
        value={value.address}
        onChange={set("address")}
        maxLength={500}
        placeholder="المدينة، الحي، الشارع"
      />
      {org && (
        <>
          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">المسؤول اللي بنتعامل معاه</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField
                label="الاسم"
                value={value.contact_name}
                onChange={set("contact_name")}
                maxLength={120}
              />
              <TextField
                label="تليفونه"
                value={value.contact_phone}
                onChange={set("contact_phone")}
                maxLength={40}
                inputMode="tel"
                dir="ltr"
                placeholder="01xxxxxxxxx"
              />
              <TextField
                label="وظيفته"
                value={value.contact_job}
                onChange={set("contact_job")}
                maxLength={120}
                placeholder="مدير المشتريات"
              />
            </div>
          </fieldset>
          <KeyContactsFields
            value={extraKeys(kind, value)}
            onChange={(k) =>
              onChange({
                ...value,
                gm_name: k.gm.name,
                gm_phone: k.gm.phone,
                rh_name: k.reservations_head.name,
                rh_phone: k.reservations_head.phone,
                acc_name: k.accountant.name,
                acc_phone: k.accountant.phone,
              })
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField
              label={`الاسم القانوني لـ${who}`}
              value={value.legal_name}
              onChange={set("legal_name")}
              maxLength={200}
            />
            <TextField
              label="الرقم الضريبي"
              value={value.tax_id}
              onChange={set("tax_id")}
              maxLength={40}
              dir="ltr"
            />
            <TextField
              label="السجل التجاري"
              value={value.commercial_registration}
              onChange={set("commercial_registration")}
              maxLength={40}
              dir="ltr"
            />
          </div>
        </>
      )}
      <TextAreaField
        label="ملاحظات"
        value={value.notes}
        onChange={set("notes")}
        maxLength={2000}
        rows={2}
      />
    </div>
  );
}
