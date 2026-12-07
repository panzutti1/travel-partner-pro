// Pure helpers of the portal hero (no React) — they only lay out the snapshot's own figures.
import type { ViewRecon } from "@/features/statements/supplier-paper";

/** the PDF's «معادلة الرصيد» as running steps: up with what became due, down with what was paid / discounted */
export function chartSteps(r: ViewRecon): { v: number; label: [string, string] }[] {
  const out: { v: number; label: [string, string] }[] = [
    { v: r.opening, label: ["رصيد افتتاحي", "Opening"] },
  ];
  let v = r.opening;
  const push = (d: number, label: [string, string]) => {
    if (Math.abs(d) < 0.005) return;
    v = Math.round((v + d) * 100) / 100;
    out.push({ v, label });
  };
  push(r.charged, ["التكلفة", "Cost"]);
  push(r.openingDue, ["رصيد افتتاحي على الحساب", "Opening on account"]);
  push(r.additions, ["إضافات", "Additions"]);
  push(-r.paid, ["المدفوعات", "Payments"]);
  push(-r.discounts, ["الخصومات والتسويات", "Discounts"]);
  push(-r.wht, ["خصم تحت حساب الضريبة", "Tax withheld"]);
  // the line ends on the statement's own closing balance
  const last = out[out.length - 1]!;
  if (Math.abs(last.v - r.closing) > 0.005)
    out.push({ v: r.closing, label: ["الرصيد الختامي", "Closing"] });
  return out;
}

/** share of the register's cost already paid, 0…1 (the gauge's white arc) */
export function gaugeShare(paid: number, total: number): number {
  if (!(total > 0.005)) return 0;
  return Math.max(0, Math.min(1, paid / total));
}

/** a font size (frame px) that keeps `text` inside `width` frame px; never above `base` */
export function fitPx(text: string, base: number, width: number, charW = 0.56): number {
  const n = Math.max(1, text.length);
  return Math.round(Math.min(base, width / (n * charW)) * 10) / 10;
}

/** `n` points spread evenly along a polyline (one per booking on the map) */
export function dotsAlong(pts: readonly [number, number][], n: number): [number, number][] {
  if (n <= 0 || pts.length < 2) return [];
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    seg.push(d);
    total += d;
  }
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    let at = ((k + 1) / (n + 1)) * total;
    let i = 0;
    while (i < seg.length - 1 && at > seg[i]!) {
      at -= seg[i]!;
      i++;
    }
    const f = seg[i]! > 0 ? at / seg[i]! : 0;
    const a = pts[i]!;
    const b = pts[i + 1]!;
    out.push([
      Math.round((a[0] + (b[0] - a[0]) * f) * 10) / 10,
      Math.round((a[1] + (b[1] - a[1]) * f) * 10) / 10,
    ]);
  }
  return out;
}
