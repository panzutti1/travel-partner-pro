// «إنشاء حجز» top, redesigned (owner 2026-11-30: an exact copy of his reference image — hero, steps, numbered
// sections, service tiles and customer-kind cards with a check when picked, one-row «مين باع الحجز» and «بيانات
// العميل», the dashed empty state and the summary card). Look only: every field, rule and payload is unchanged;
// «احجز» keeps its word (owner's answer) and «مين باع الحجز» keeps the staff list in the reference's row.
// Scoped CSS on `.vnb`; the dark theme uses the owner's tokens, the light theme maps them to the app's own.
import type { ReactNode } from "react";
import { CalendarPlus, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { DecorArt } from "@/features/customers/ProfileArt";

export const NB_CSS = `
.vnb{--n-card:var(--card);--n-tile:color-mix(in oklab,var(--muted) 45%,var(--card));--n-sel:color-mix(in oklab,var(--primary) 9%,var(--card));
--n-line:var(--border);--n-in-line:var(--border);--n-in:var(--background);--n-act:var(--primary);--n-on:var(--primary-foreground);
--n-tx:var(--foreground);--n-tx2:var(--muted-foreground);--n-gold:#f5b800;--n-gold-tx:#1a1300;--n-warn:#b45309;--n-ico:color-mix(in oklab,var(--primary) 12%,var(--card));
font-family:"Cairo",var(--font-sans);color:var(--n-tx)}
.dark .vnb{--n-card:#052629;--n-tile:#062428;--n-sel:#0B363A;--n-line:#164446;--n-in-line:#31585C;--n-in:#041E22;--n-act:#2DE7D2;--n-on:#041A1E;
--n-tx:#F0F7F6;--n-tx2:#A5C1BF;--n-gold:#FFC21A;--n-gold-tx:#1A1300;--n-warn:#F5C451;--n-ico:#0B363A}
.vnb .num{font-family:"Inter",var(--font-sans);font-variant-numeric:tabular-nums}
.vnb-card{border:1px solid var(--n-line);background:var(--n-card);border-radius:16px;padding:16px 18px;container-type:inline-size}
.vnb-h{display:flex;align-items:center;gap:10px;margin:0 0 14px;font-size:17px;font-weight:800;color:var(--n-tx)}
.vnb-h>svg{width:20px;height:20px;flex:none;color:var(--n-act)}
.vnb-h small{font-size:12px;font-weight:500;color:var(--n-tx2)}
.vnb-h .end{margin-inline-start:auto}
/* hero */
.vnb-hero{position:relative;overflow:hidden;display:flex;align-items:center;min-height:96px;border:1px solid var(--n-line);border-radius:16px;background:var(--n-card);margin-bottom:16px}
.vnb-hero .art{position:absolute;inset-block:0;inset-inline-end:0;width:70%;height:100%;object-fit:cover;object-position:50% 45%}
.vnb-hero .fade{position:absolute;inset:0;background:linear-gradient(to left,var(--n-card) 30%,color-mix(in oklab,var(--n-card) 55%,transparent) 48%,transparent 75%)}
[dir=ltr] .vnb-hero .fade{background:linear-gradient(to right,var(--n-card) 30%,color-mix(in oklab,var(--n-card) 55%,transparent) 48%,transparent 75%)}
.vnb-hero .in{position:relative;display:flex;align-items:center;gap:14px;padding:16px 22px;flex:1;min-width:0}
.vnb-hero .ic{display:grid;place-items:center;width:52px;height:52px;flex:none;color:var(--n-act)}
.vnb-hero .ic svg{width:44px;height:44px;stroke-width:1.6}
.vnb-hero h1{margin:0;font-size:30px;font-weight:800;line-height:1.25}
.vnb-hero p{margin:2px 0 0;font-size:13px;color:var(--n-tx2)}
.vnb-hero .act{margin-inline-start:auto;position:relative}
@media (max-width:640px){.vnb-hero .art{width:100%;opacity:.35}.vnb-hero h1{font-size:22px}.vnb-hero .ic{width:40px;height:40px}.vnb-hero .ic svg{width:34px;height:34px}}
/* steps */
.vnb-steps{border:1px solid var(--n-line);background:var(--n-card);border-radius:16px;padding:10px 22px}
.vnb-steps ol{display:flex;align-items:center;gap:12px;margin:0;padding:0;list-style:none}
.vnb-steps li{display:flex;align-items:center;gap:12px;min-width:0;flex:1}
.vnb-steps li:last-child{flex:none}
.vnb-steps button{display:flex;align-items:center;gap:12px;min-width:0;color:var(--n-tx);background:none;border:0;padding:0;cursor:pointer}
.vnb-steps .n{display:grid;place-items:center;width:36px;height:36px;flex:none;border-radius:999px;background:var(--n-sel);font:700 15px "Inter",var(--font-sans);color:var(--n-tx)}
.vnb-steps .t{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vnb-steps [aria-current=step] .n{background:var(--n-act);color:var(--n-on);box-shadow:0 0 0 5px color-mix(in oklab,var(--n-act) 18%,transparent),0 0 18px color-mix(in oklab,var(--n-act) 45%,transparent)}
.vnb-steps [aria-current=step] .t{font-size:18px;font-weight:800;color:var(--n-act)}
.vnb-steps .done .n{background:color-mix(in oklab,var(--n-act) 22%,var(--n-sel));color:var(--n-act)}
.vnb-steps .ln{flex:1;height:1px;min-width:12px;background:linear-gradient(to left,var(--n-line),color-mix(in oklab,var(--n-act) 35%,var(--n-line)),var(--n-line))}
.vnb-steps .done+.ln,.vnb-steps li.done .ln{background:color-mix(in oklab,var(--n-act) 55%,transparent)}
@media (max-width:640px){.vnb-steps{padding:10px 12px}.vnb-steps .t{display:none}}
/* tiles */
.vnb-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}
.vnb-tile{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:100px;border:1px solid var(--n-line);border-radius:12px;background:var(--n-tile);color:var(--n-tx);font-size:16px;font-weight:700;cursor:pointer;transition:border-color .15s,background .15s,transform .15s}
.vnb-tile:hover{border-color:color-mix(in oklab,var(--n-act) 55%,var(--n-line));transform:translateY(-1px)}
.vnb-tile:focus-visible,.vnb-kind:focus-visible{outline:2px solid var(--n-act);outline-offset:2px}
.vnb-tile[aria-pressed=true]{border:2px solid var(--n-act);background:var(--n-sel)}
.vnb-tile .ib{display:grid;place-items:center;width:46px;height:46px;border-radius:999px}
.vnb-tile .ib svg{width:22px;height:22px}
.vnb-chk{position:absolute;top:8px;inset-inline-end:8px;display:grid;place-items:center;min-width:24px;height:24px;padding:0 5px;border-radius:999px;background:var(--n-act);color:var(--n-on);font:700 12px "Inter",var(--font-sans)}
.vnb-chk svg{width:15px;height:15px;stroke-width:3}
@container (max-width:620px){.vnb-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}
/* customer kinds */
.vnb-kinds{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.vnb-kind{position:relative;display:flex;align-items:center;gap:16px;min-height:88px;border:1px solid var(--n-line);border-radius:12px;background:var(--n-tile);padding:14px 18px;padding-inline-end:38px;text-align:start;color:var(--n-tx);cursor:pointer;transition:border-color .15s,background .15s}
.vnb-kind:hover{border-color:color-mix(in oklab,var(--n-act) 55%,var(--n-line))}
.vnb-kind[aria-checked=true]{border:2px solid var(--n-act);background:var(--n-sel);padding:13px 17px;padding-inline-end:37px}
.vnb-kind .ib{display:grid;place-items:center;width:58px;height:58px;flex:none;border-radius:999px;background:var(--n-ico);color:var(--n-act)}
.vnb-kind .ib svg{width:26px;height:26px}
.vnb-kind b{display:block;font-size:16px;font-weight:800}
.vnb-kind span.h{display:block;margin-top:2px;font-size:12px;line-height:1.6;color:var(--n-tx2)}
@container (max-width:760px){.vnb-kinds{grid-template-columns:minmax(0,1fr)}}
/* one-row sections */
.vnb-row{display:flex;align-items:flex-start;gap:24px}
.vnb-row>.vnb-h{margin:8px 0 0;flex:none;min-width:9.5rem}
.vnb-row>.body{flex:1;min-width:0}
@container (max-width:700px){.vnb-row{flex-direction:column;gap:12px}.vnb-row>.vnb-h{margin:0}}
.vnb-sel{position:relative}
.vnb-sel select{appearance:none;width:100%;height:44px;border:1px solid var(--n-in-line);border-radius:10px;background:var(--n-in);color:var(--n-tx);padding-inline:40px 44px;font-size:15px;font-weight:700}
.vnb-sel>svg{position:absolute;top:50%;width:17px;height:17px;transform:translateY(-50%);pointer-events:none;color:var(--n-tx2)}
.vnb-sel>svg.s{inset-inline-start:14px}
.vnb-sel>svg.e{inset-inline-end:16px;color:var(--n-tx)}
.vnb-note{margin:8px 0 0;font-size:12px;color:var(--n-tx2)}
.vnb-fields{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) auto auto;gap:14px 24px;align-items:end}
@container (max-width:1000px){.vnb-fields{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
@container (max-width:480px){.vnb-fields{grid-template-columns:minmax(0,1fr)}}
.vnb-f{display:grid;gap:6px;min-width:0}
.vnb-f>.lb{font-size:14px;font-weight:700;color:var(--n-tx)}
.vnb-f>.lb small{font-size:12px;font-weight:500;color:var(--n-tx2)}
.vnb-f>.lb .req{color:var(--bad)}
.vnb-in{position:relative}
.vnb-in input{width:100%;height:44px;border:1px solid var(--n-in-line);border-radius:10px;background:var(--n-in);color:var(--n-tx);padding-inline:40px 14px;font-size:14px}
.vnb-in input::placeholder,.vnb-notes textarea::placeholder{color:var(--n-tx2);opacity:.8}
.vnb-in input:focus-visible,.vnb-sel select:focus-visible,.vnb-notes textarea:focus-visible{outline:none;border-color:var(--n-act);box-shadow:0 0 0 1px var(--n-act)}
.vnb-in input[aria-invalid=true]{border-color:var(--bad)}
[dir=rtl] .vnb-in input[dir=ltr]{padding-left:14px;padding-right:40px}
[dir=ltr] .vnb-in input[dir=ltr]{padding-left:40px;padding-right:14px}
.vnb-in>svg{position:absolute;top:50%;inset-inline-start:14px;width:17px;height:17px;transform:translateY(-50%);color:var(--n-tx2);pointer-events:none}
.vnb-cnt{display:flex;align-items:center;gap:10px}
.vnb-cnt>svg{width:22px;height:22px;flex:none;color:var(--n-act)}
.vnb-step{display:flex;align-items:center;gap:4px;height:44px;border:1px solid var(--n-in-line);border-radius:999px;background:var(--n-in);padding:0 6px}
.vnb-step button{display:grid;place-items:center;width:32px;height:32px;border-radius:999px;color:var(--n-tx2);background:none;border:0;cursor:pointer}
.vnb-step button:hover:not(:disabled){color:var(--n-act)}
.vnb-step button:disabled{opacity:.4;cursor:default}
.vnb-step input{width:44px;height:32px;border:0;border-radius:8px;background:var(--n-sel);color:var(--n-tx);text-align:center;font:700 16px "Inter",var(--font-sans)}
/* empty state */
.vnb-empty{border:1.5px dashed color-mix(in oklab,var(--n-act) 30%,var(--n-line));border-radius:16px;padding:22px 16px 26px;text-align:center}
.vnb-empty img{display:block;margin:0 auto 12px;width:150px;height:96px;border-radius:12px;object-fit:cover}
.vnb-empty b{display:block;font-size:18px;font-weight:800}
.vnb-empty span{display:block;margin-top:6px;font-size:13px;color:var(--n-tx2)}
/* summary */
.vnb-sum{border:1px solid var(--n-line);background:var(--n-card);border-radius:16px;padding:14px;display:grid;gap:14px}
.vnb-sum .ban{position:relative;height:96px;overflow:hidden;border-radius:12px}
.vnb-sum .ban .f{position:absolute;inset:0;background:linear-gradient(to top,var(--n-card),transparent 70%)}
.vnb-sum h2{display:flex;align-items:center;gap:8px;margin:0;font-size:19px;font-weight:800}
.vnb-sum h2 svg{width:20px;height:20px;color:var(--n-act)}
.vnb-dl{margin:0;display:grid;font-size:14px}
.vnb-dl>div{display:flex;justify-content:space-between;gap:10px;padding:7px 2px;border-bottom:1px solid var(--n-line)}
.vnb-dl dt{color:var(--n-tx2)}
.vnb-dl dd{margin:0;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vnb-total{display:flex;align-items:center;gap:12px;border:1px solid var(--n-line);border-radius:12px;background:var(--n-sel);padding:14px 16px}
.vnb-total .t{flex:1;min-width:0}
.vnb-total .t>span{display:block;font-size:14px;color:var(--n-tx)}
.vnb-total .t>b{display:block;margin-top:2px;font:800 22px "Inter",var(--font-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vnb-total>svg{width:30px;height:30px;flex:none;color:var(--n-act)}
.vnb-notes{display:grid;gap:8px}
.vnb-notes>span{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:700}
.vnb-notes>span small{font-weight:500;color:var(--n-tx2)}
.vnb-notes>span svg{width:18px;height:18px;color:var(--n-act)}
.vnb-notes textarea{width:100%;min-height:76px;resize:vertical;border:1px solid var(--n-in-line);border-radius:10px;background:var(--n-in);color:var(--n-tx);padding:10px 12px;font-size:13px}
.vnb-tip{border:1px solid color-mix(in oklab,var(--n-gold) 60%,transparent);border-radius:12px;background:color-mix(in oklab,var(--n-gold) 7%,transparent);padding:12px 14px}
.vnb-tip b{display:flex;align-items:center;gap:6px;font-size:15px;font-weight:800;color:var(--n-warn)}
.vnb-tip b svg{width:18px;height:18px}
.vnb-tip p{margin:6px 0 0;font-size:13px;line-height:1.7;color:var(--n-tx)}
.vnb-tip.bad{border-color:color-mix(in oklab,var(--bad) 55%,transparent);background:color-mix(in oklab,var(--bad) 8%,transparent)}
.vnb-tip.bad b{color:var(--bad)}
.vnb-go{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:52px;border:0;border-radius:12px;background:var(--n-gold);color:var(--n-gold-tx);font-size:19px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px color-mix(in oklab,var(--n-gold) 25%,transparent);transition:filter .15s}
.vnb-go:hover:not(:disabled){filter:brightness(1.06)}
.vnb-go:disabled{opacity:.6;cursor:default}
.vnb-go svg{width:20px;height:20px;stroke-width:2.6}
.vnb-hint{margin:0;text-align:center;font-size:11.5px;color:var(--n-tx2)}
`;

/** the page's top: picture, icon, title and the line under it (the route's header) */
export function NbHero({ actions }: { actions?: ReactNode }) {
  return (
    <div className="vnb">
      <style>{NB_CSS}</style>
      <header className="vnb-hero">
        <DecorArt name="booking-banner-wing" className="art" />
        <span className="fade" aria-hidden />
        <div className="in">
          <span className="ic" aria-hidden>
            <CalendarPlus />
          </span>
          <div className="min-w-0">
            <h1>إنشاء حجز جديد</h1>
            <p>اختر الخدمة – العميل – المسافرين – أضف تفاصيل الحجز ثم احجز.</p>
          </div>
          {actions ? <div className="act">{actions}</div> : null}
        </div>
      </header>
    </div>
  );
}

/** numbered steps; each jumps to its section (a closed capsule opens first) */
export function NbSteps({
  steps,
  className,
}: {
  steps: { id: string; label: string; done: boolean }[];
  className?: string;
}) {
  const current = steps.findIndex((x) => !x.done);
  return (
    <nav aria-label="خطوات الحجز" className={cn("vnb-steps", className)}>
      <ol>
        {steps.map((st, i) => (
          <li key={st.label} className={cn(st.done && "done")}>
            <button
              type="button"
              aria-current={i === current ? "step" : undefined}
              onClick={() => {
                window.dispatchEvent(new CustomEvent("vx-reveal", { detail: st.id }));
                setTimeout(
                  () =>
                    document
                      .getElementById(st.id)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  60,
                );
              }}
            >
              <span className="n">{st.done ? <Check className="size-4" /> : i + 1}</span>
              <span className="t">{st.label}</span>
            </button>
            {i < steps.length - 1 ? <span className="ln" aria-hidden /> : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** a section's heading: icon then title (and anything after it) */
export function NbHead({
  icon: Icon,
  children,
  as: Tag = "h2",
}: {
  icon: typeof Check;
  children: ReactNode;
  as?: "h2" | "h3";
}) {
  return (
    <Tag className="vnb-h">
      <Icon aria-hidden />
      {children}
    </Tag>
  );
}

/** the check (or the count when 2+) on a picked tile / card */
export function NbCheck({ n = 1 }: { n?: number }) {
  return (
    <span className="vnb-chk" aria-hidden>
      {n > 1 ? n : <Check />}
    </span>
  );
}
