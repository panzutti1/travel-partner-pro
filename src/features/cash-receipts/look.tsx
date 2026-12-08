// The look of the money-in pages (owner 2026-12-05): «إيصالات استلام نقدية» first, then «إيرادات أخرى» in the same
// design. Scoped CSS `.vxcr` (the owner's dark palette under `.dark`, light mapping by default) + small shared parts.
import { changePct } from "./model";

export const LOOK_CSS = `
.vxcr{--c-bg:var(--vx-bg);--c-sf:var(--vx-surface);--c-sf2:var(--vx-surface-2);--c-ln:var(--vx-line);--c-acc:var(--vx-teal);--c-acc-fg:#FFFFFF;--c-ok:var(--vx-success);--c-warn:var(--vx-warning);
--c-bad:var(--vx-danger);--c-tx:var(--vx-text);--c-tx2:var(--vx-text-2);--c-hover:var(--vx-bg-2);--c-sel:var(--vx-selected);--c-glow:rgba(10,143,126,.12)}
.dark .vxcr{--c-bg:#0F0F0F;--c-sf:#141414;--c-sf2:#1F1F1F;--c-ln:#2A2A2A;--c-acc:#FF6A3D;--c-acc-fg:#0F0F0F;--c-ok:#22C58B;
--c-warn:#F3C65B;--c-bad:#F07878;--c-tx:#F4F4F4;--c-tx2:#9F9F9F;--c-hover:#1F1F1F;--c-sel:#1F1F1F;--c-glow:rgba(255,106,61,.16)}
.vxcr{font-family:"Cairo",var(--font-sans);color:var(--c-tx);background:var(--c-bg);border-radius:16px;padding:14px;display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.vxcr *{min-width:0}
.vxcr .num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxcr-layout{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
@media(min-width:1180px){.vxcr-layout.has-panel{grid-template-columns:380px minmax(0,1fr)}}
.vxcr-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px}
.vxcr-title{display:flex;align-items:center;gap:10px;font-size:24px;font-weight:800;line-height:1.25}
.vxcr-title svg{width:30px;height:30px;color:var(--c-acc)}
.vxcr-sub{font-size:13px;color:var(--c-tx2);margin-top:4px}
.vxcr-actions{display:flex;flex-wrap:wrap;gap:8px}
.vxcr-btn{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 16px;border-radius:10px;
border:1px solid var(--c-ln);background:var(--c-sf);font-size:13.5px;font-weight:700;color:var(--c-tx);white-space:nowrap}
.vxcr-btn:hover{border-color:var(--c-acc)}
.vxcr-btn:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.vxcr-btn[disabled]{opacity:.55;cursor:default}
.vxcr-btn.pri{background:var(--c-acc);border-color:var(--c-acc);color:var(--c-acc-fg);box-shadow:0 6px 18px var(--c-glow)}
.vxcr-btn svg{width:17px;height:17px}
.vxcr-kpis{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:1024px){.vxcr-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
.vxcr-kpi{position:relative;display:flex;flex-direction:column;gap:6px;padding:14px 16px;border-radius:12px;border:1px solid var(--c-ln);background:linear-gradient(180deg,var(--c-sf),var(--c-sf2))}
.vxcr-kpi.main{border:1.5px solid var(--c-acc);box-shadow:0 0 22px var(--c-glow)}
.vxcr-kpi .h{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13.5px;font-weight:700}
.vxcr-kpi .ic{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:var(--c-sf2);border:1px solid var(--c-ln);color:var(--c-acc)}
.vxcr-kpi .ic svg{width:22px;height:22px}
.vxcr-kpi .v{font-size:22px;font-weight:800;line-height:1.2}
.vxcr-kpi.main .v .amt{color:var(--c-acc)}
.vxcr-kpi .s{font-size:11.5px;color:var(--c-tx2)}
.vxcr-kpi .s.up{color:var(--c-ok)} .vxcr-kpi .s.down{color:var(--c-bad)}
.vxcr-card{border:1px solid var(--c-ln);background:var(--c-sf);border-radius:12px}
.vxcr-filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;padding:12px}
.vxcr-f{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--c-tx2)}
.vxcr-in{display:flex;align-items:center;gap:6px;height:38px;padding:0 10px;border-radius:9px;border:1px solid var(--c-ln);background:var(--c-sf2);color:var(--c-tx)}
.vxcr-in:focus-within{border-color:var(--c-acc)}
.vxcr-in svg{width:16px;height:16px;color:var(--c-tx2)}
.vxcr-in input,.vxcr-in select{all:unset;box-sizing:border-box;font-size:13px;min-width:0;width:100%;color:var(--c-tx);font-family:inherit}
.vxcr-in select option{background:var(--c-sf);color:var(--c-tx)}
.vxcr-more{display:none}
@media(max-width:767px){.vxcr-adv{display:none}.vxcr-adv.open{display:flex}.vxcr-more{display:inline-flex}}
.vxcr-list-h{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--c-ln)}
.vxcr-list-h b{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:800}
.vxcr-list-h b svg{width:20px;height:20px;color:var(--c-acc)}
.vxcr-list-h small{font-size:13px;font-weight:600;color:var(--c-tx2)}
.vxcr-tw{overflow-x:auto}
.vxcr-t{width:100%;border-collapse:collapse;font-size:13px}
.vxcr-t th{position:sticky;top:0;background:var(--c-sf2);color:var(--c-tx2);font-weight:700;font-size:12px;text-align:start;padding:10px 12px;border-bottom:1px solid var(--c-ln);white-space:nowrap}
.vxcr-t th button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.vxcr-t th button svg{width:13px;height:13px}
.vxcr-t td{padding:9px 12px;border-bottom:1px solid var(--c-ln);vertical-align:middle}
.vxcr-t tbody tr{cursor:pointer;transition:background .12s}
.vxcr-t tbody tr:hover{background:var(--c-hover)}
.vxcr-t tbody tr[aria-selected=true]{background:var(--c-sel);box-shadow:inset -3px 0 0 var(--c-acc)}
.vxcr-t tbody tr.rev{opacity:.6}
.vxcr-t .ref{color:var(--c-acc);font-weight:800}
.vxcr-t .amt{font-weight:800;font-size:14px;white-space:nowrap}
.vxcr-t .muted{color:var(--c-tx2);font-size:11.5px}
.vxcr-t .cut{display:block;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vxcr-dot{all:unset;cursor:pointer;display:inline-grid;place-items:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--c-ln);background:var(--c-sf2)}
.vxcr-dot:hover{border-color:var(--c-acc)}
.vxcr-chip{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700}
.vxcr-chip.ok{color:var(--c-ok);border:1px solid color-mix(in oklab,var(--c-ok) 45%,transparent)}
.vxcr-chip.wait{color:var(--c-warn);border:1px solid color-mix(in oklab,var(--c-warn) 45%,transparent)}
.vxcr-chip.bad{color:var(--c-bad);border:1px solid color-mix(in oklab,var(--c-bad) 45%,transparent)}
.vxcr-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px}
.vxcr-pages{display:flex;align-items:center;gap:6px}
.vxcr-pg{all:unset;box-sizing:border-box;cursor:pointer;display:grid;place-items:center;min-width:36px;height:36px;padding:0 8px;border-radius:9px;border:1px solid var(--c-ln);background:var(--c-sf2);font-weight:700;font-size:13px}
.vxcr-pg[aria-current=page]{background:var(--c-acc);border-color:var(--c-acc);color:var(--c-acc-fg)}
.vxcr-pg[disabled]{opacity:.45;cursor:default}
.vxcr-empty{padding:40px 16px;text-align:center;color:var(--c-tx2)}
.vxcr-cards{display:none}
@media(max-width:767px){.vxcr-tw{display:none}.vxcr-cards{display:grid;gap:8px;padding:10px}}
.vxcr-mc{all:unset;box-sizing:border-box;cursor:pointer;display:grid;gap:4px;padding:12px;border-radius:10px;border:1px solid var(--c-ln);background:var(--c-sf2)}
.vxcr-mc .r1{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.vxcr-panel{border:1px solid var(--c-ln);background:var(--c-sf);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:12px;align-self:start}
@media(min-width:1180px){.vxcr-panel{position:sticky;top:4.5rem;max-height:calc(100dvh - 5.5rem);overflow-y:auto}}
.vxcr-panel .ph{display:flex;align-items:center;justify-content:space-between;font-size:18px;font-weight:800}
.vxcr-box{border:1px solid var(--c-ln);background:var(--c-sf2);border-radius:10px;padding:12px}
.vxcr-sec{border:1px solid var(--c-ln);border-radius:10px;overflow:hidden}
.vxcr-sec h4{display:flex;align-items:center;gap:8px;margin:0;padding:9px 12px;font-size:14px;font-weight:800;background:var(--c-sf2);border-bottom:1px solid var(--c-ln)}
.vxcr-sec h4 svg{width:17px;height:17px;color:var(--c-acc)}
.vxcr-kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 12px;padding:10px 12px;font-size:13px}
.vxcr-kv dt{display:flex;align-items:center;gap:6px;color:var(--c-tx2)}
.vxcr-kv dt svg{width:15px;height:15px}
.vxcr-kv dd{margin:0;font-weight:700;text-align:end;overflow-wrap:anywhere}
.vxcr-panel .acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:auto}
.vxcr-panel .acts .wide{grid-column:1/-1;justify-content:center}
.vxcr-panel .acts .vxcr-btn{justify-content:center}
`;

export function money(v: number, c: string) {
  return `${c} ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function moneyLines(m: Record<string, number>) {
  const e = Object.entries(m);
  if (!e.length) return <span className="num">—</span>;
  return e.map(([c, v]) => (
    <div key={c} className="num">
      {c} <span className="amt">{v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
    </div>
  ));
}

export function Change({ now, before, unit = "" }: { now: number; before: number | undefined; unit?: string }) {
  const p = changePct(now, before);
  if (p === null) return <span className="s">{before === 0 ? "مفيش في الفترة السابقة" : "— الفترة السابقة"}</span>;
  if (p === 0) return <span className="s">— نفس الفترة السابقة{unit}</span>;
  return (
    <span className={`s ${p > 0 ? "up" : "down"}`}>
      <span className="num">
        {p > 0 ? "↑ +" : "↓ "}
        {p}%
      </span>{" "}
      عن الفترة السابقة
    </span>
  );
}

/** 1 … 4 5 6 … 12 (0 = a gap) */
export function pageButtons(at: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = new Set([1, pages, at - 1, at, at + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...out].sort((a, b) => a - b);
  const res: number[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1]! > 1) res.push(0);
    res.push(p);
  });
  return res;
}

