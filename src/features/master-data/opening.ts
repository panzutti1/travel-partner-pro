// الرصيد الافتتاحي typed on a new cash / bank account: blank = none (0), otherwise a positive amount
// (Arabic digits and thousands commas accepted). NaN = not a valid amount.
export function readOpening(text: string): number {
  const t = text
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, ".")
    .replace(/[,٬\s]/g, "");
  if (!t) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  const n = Number(t);
  return n > 0 ? n : NaN;
}
