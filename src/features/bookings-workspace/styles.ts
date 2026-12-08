// «كل الحجوزات» workspace look: the reference's dark palette under .dark, the shared --vx-* tokens by day.
// Scoped to .vxws; the booking page's own cards inside the panel keep their app look (bg-card…).
export const WS_CSS = `
.vxws{--w-bg:var(--vx-bg);--w-card:var(--vx-surface);--w-up:var(--vx-bg-2);--w-line:var(--vx-line);--w-row:var(--vx-divider);
--w-acc:var(--vx-teal);--w-good:var(--vx-success);--w-bad:var(--vx-danger);--w-wait:var(--vx-warning,#B7791F);--w-info:#2B7BB9;
--w-tx:var(--vx-text);--w-tx2:var(--vx-text-2);--w-onacc:#fff;--w-sel:color-mix(in oklab,var(--w-acc) 10%,transparent)}
.dark .vxws{--w-bg:#0F0F0F;--w-card:#141414;--w-up:#1F1F1F;--w-line:#2C2C2C;--w-row:#232323;
--w-acc:#FF6A3D;--w-good:#22C58B;--w-bad:#EF7777;--w-wait:#F2B84B;--w-info:#5BB4F0;
--w-tx:#F4F4F4;--w-tx2:#A2A2A2;--w-onacc:#171717;--w-sel:rgba(255,106,61,.10)}
.vxws{font-family:"Cairo",var(--font-sans);color:var(--w-tx);background:var(--w-bg);border-radius:16px;padding:14px;display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
.vxws .num{font-variant-numeric:tabular-nums;unicode-bidi:isolate}
.vxws svg{flex:none}
.vxws .muted{color:var(--w-tx2)}
.vxws .good{color:var(--w-good)}.vxws .bad{color:var(--w-bad)}
.vxws .cut{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.vxws small{font-size:11.5px}
.ws-pagehead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.ws-pagehead h1{display:flex;align-items:center;gap:10px;font-size:25px;font-weight:800;line-height:1.2}
.ws-pagehead h1 svg{width:26px;height:26px;color:var(--w-acc)}
.ws-pagehead p{font-size:12.5px;color:var(--w-tx2);margin-top:3px}
.ws-pagehead .acts{display:flex;flex-wrap:wrap;gap:8px}
.ws-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:38px;padding:0 14px;border-radius:10px;border:1px solid var(--w-line);background:var(--w-card);color:var(--w-tx);font-size:13px;font-weight:700;white-space:nowrap;cursor:pointer}
.ws-btn svg{width:16px;height:16px}
.ws-btn:hover:not(:disabled){border-color:var(--w-acc)}
.ws-btn:focus-visible,.ws-ico:focus-visible,.ws-act:focus-visible{outline:2px solid var(--w-acc);outline-offset:2px}
.ws-btn:disabled{opacity:.45;cursor:not-allowed}
.ws-btn.pri{background:var(--w-acc);border-color:var(--w-acc);color:var(--w-onacc)}
.ws-btn.pri:hover:not(:disabled){filter:brightness(1.07)}
.ws-btn.ghost{background:transparent}
.ws-btn.on{border-color:var(--w-acc);color:var(--w-acc)}
.ws-btn.sm{height:32px;padding:0 10px;font-size:12.5px}
.ws-btn.line{width:100%;justify-content:flex-start;background:transparent}
.ws-ico{display:grid;place-items:center;width:34px;height:34px;border-radius:9px;border:1px solid var(--w-line);background:transparent;color:var(--w-tx);cursor:pointer}
.ws-ico svg{width:17px;height:17px}
.ws-ico.sm{width:28px;height:28px}
.ws-ico:hover{border-color:var(--w-acc);color:var(--w-acc)}
.ws-chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.ws-chip{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--w-line);background:var(--w-card);color:var(--w-tx2);font-size:12.5px;cursor:pointer}
.ws-chip svg{width:15px;height:15px}
.ws-chip b{color:var(--w-tx);font-size:13px}
.ws-chip.bad svg{color:var(--w-bad)}.ws-chip.info svg{color:var(--w-info)}.ws-chip.wait svg{color:var(--w-wait)}
.ws-chip[aria-pressed=true]{border-color:var(--w-acc);color:var(--w-tx);background:var(--w-sel)}
.ws-sel{position:relative;display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 10px;border:1px solid var(--w-line);border-radius:10px;background:var(--w-card);font-size:13px;min-width:9.5rem}
.ws-sel.slim{height:32px;min-width:0}
.ws-sel svg{width:16px;height:16px;color:var(--w-tx2)}
.ws-sel .k{color:var(--w-tx2);font-weight:700;white-space:nowrap}
.ws-sel select{flex:1;min-width:0;background:transparent;border:0;color:var(--w-tx);font:inherit;font-weight:700;cursor:pointer}
.ws-sel select option{background:var(--w-card);color:var(--w-tx)}
.ws-sel:focus-within,.ws-search:focus-within,.ws-date:focus-within{outline:2px solid var(--w-acc);outline-offset:1px}
.ws-sel select:focus{outline:none}
.ws-grid{scroll-margin-top:4.5rem;display:grid;gap:12px;grid-template-columns:minmax(0,1fr);align-items:start}
@media (min-width:1024px){.ws-grid.has-panel{grid-template-columns:minmax(0,58fr) minmax(0,42fr)}
.ws-grid.has-panel.no-list{grid-template-columns:minmax(0,1fr)}
.ws-grid.no-list .ws-listcard{display:none}}
@media (min-width:1024px) and (max-width:1439px){.ws-grid.has-panel:not(.no-list){grid-template-columns:minmax(0,60fr) minmax(0,40fr)}}
@media (max-width:1023px){.ws-split-only{display:none}}
.ws-listcard{border:1px solid var(--w-line);border-radius:14px;background:var(--w-card);overflow:hidden;min-width:0;container-type:inline-size}
@container (max-width:620px){.ws-table.compact .c-hotel{display:none}}
@container (max-width:500px){.ws-table.compact .c-out{display:none}}
@container (max-width:420px){.ws-table.compact .c-in{display:none}}
.ws-filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px}
.ws-search{display:flex;align-items:center;gap:8px;height:38px;flex:1 1 15rem;padding:0 12px;border:1px solid var(--w-line);border-radius:10px;background:var(--w-bg)}
.ws-search svg{width:16px;height:16px;color:var(--w-tx2)}
.ws-search input{flex:1;min-width:0;background:transparent;border:0;color:var(--w-tx);font:inherit;font-size:13px}
.ws-search input:focus{outline:none}
.ws-search button{display:grid;place-items:center;color:var(--w-tx2)}
.ws-adv{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 12px 12px}
.ws-date{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 10px;border:1px solid var(--w-line);border-radius:10px;background:var(--w-card);font-size:12.5px;color:var(--w-tx2)}
.ws-date input{background:transparent;border:0;color:var(--w-tx);font:inherit}
.ws-date input:focus{outline:none}
.ws-tablewrap{overflow:auto;max-height:calc(100dvh - 15rem);border-top:1px solid var(--w-line)}
.ws-table{width:100%;border-collapse:collapse;font-size:13px}
.ws-table thead th{position:sticky;top:0;z-index:1;height:42px;padding:0 10px;text-align:start;font-size:12.5px;font-weight:800;background:var(--w-up);white-space:nowrap}
.ws-table th button{display:inline-flex;align-items:center;gap:4px;font:inherit;color:inherit}
.ws-table th button svg{width:13px;height:13px;color:var(--w-tx2)}
.ws-table td{height:50px;padding:4px 10px;border-bottom:1px solid var(--w-row);white-space:nowrap;vertical-align:middle}
.ws-table td.nm{white-space:normal;max-width:13rem}
.ws-table.compact td.nm{max-width:7.5rem}
.ws-table.compact td,.ws-table.compact thead th{padding-inline:6px;font-size:12.5px}
.ws-table.compact td:first-child,.ws-table.compact th:first-child{display:none}
.ws-table.compact .ws-badge{padding:0 7px}
.ws-table td.b{font-weight:800}
.ws-table td small{display:block}
.ws-table tbody tr{cursor:pointer;transition:background .12s}
.ws-table tbody tr:hover td{background:var(--w-sel)}
.ws-table tbody tr[aria-selected=true] td{background:var(--w-sel)}
.ws-table tbody tr[aria-selected=true] td:first-child,.ws-table.compact tbody tr[aria-selected=true] td:nth-child(2){box-shadow:inset -3px 0 0 var(--w-acc)}
.ws-table tbody tr:focus-visible{outline:2px solid var(--w-acc);outline-offset:-2px}
.ws-table tr.off td{opacity:.6}
.ws-table .ref{font-weight:800;color:var(--w-acc)}
.ws-table .c-act{width:1%}
.ws-table .acts{display:inline-flex;gap:6px}
.ws-act{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 9px;border-radius:8px;border:1px solid var(--w-line);background:transparent;color:var(--w-tx);font-size:12px;font-weight:700;cursor:pointer}
.ws-act svg{width:14px;height:14px}
.ws-act:hover:not(:disabled),.ws-act.on{border-color:var(--w-acc);color:var(--w-acc)}
.ws-act:disabled{opacity:.45;cursor:not-allowed}
.ws-table.compact .c-act{display:none}
.ws-badge{display:inline-flex;align-items:center;height:22px;padding:0 10px;border-radius:999px;font-size:11.5px;font-weight:700;border:1px solid;white-space:nowrap}
.ws-badge.ok{color:var(--w-good);border-color:color-mix(in oklab,var(--w-good) 45%,transparent);background:color-mix(in oklab,var(--w-good) 12%,transparent)}
.ws-badge.wait{color:var(--w-wait);border-color:color-mix(in oklab,var(--w-wait) 45%,transparent);background:color-mix(in oklab,var(--w-wait) 12%,transparent)}
.ws-badge.bad{color:var(--w-bad);border-color:color-mix(in oklab,var(--w-bad) 45%,transparent);background:color-mix(in oklab,var(--w-bad) 10%,transparent)}
.ws-badge.info{color:var(--w-info);border-color:color-mix(in oklab,var(--w-info) 45%,transparent);background:color-mix(in oklab,var(--w-info) 10%,transparent)}
.ws-badge.off{color:var(--w-tx2);border-color:var(--w-line);background:transparent}
.ws-foot2{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-top:1px solid var(--w-line);font-size:13px;color:var(--w-tx2)}
.ws-foot2 b{color:var(--w-tx)}
.ws-pg{display:flex;align-items:center;gap:5px}
.ws-pg button{min-width:32px;height:32px;border-radius:8px;border:1px solid var(--w-line);background:var(--w-card);color:var(--w-tx);font-weight:700;display:grid;place-items:center}
.ws-pg button svg{width:15px;height:15px}
.ws-pg button[aria-current=page]{background:var(--w-acc);border-color:var(--w-acc);color:var(--w-onacc)}
.ws-pg button:disabled{opacity:.4}
.ws-sk{display:grid;gap:8px;padding:12px}
.ws-sk div{height:40px;border-radius:9px;background:var(--w-up);animation:wsp 1.2s ease-in-out infinite}
@keyframes wsp{50%{opacity:.5}}
.ws-empty{padding:36px 12px;text-align:center;color:var(--w-tx2)}
/* the panel: a short header + the parts as tabs on top + ONE scrolling body + the save bar */
.ws-panelwrap{min-width:0}
@media (min-width:1024px){.ws-panelwrap{position:sticky;top:4.5rem}}
.ws-panel{border:1px solid var(--w-line);border-radius:14px;background:var(--w-card);display:flex;flex-direction:column;min-width:0;height:calc(100dvh - 5.5rem);min-height:520px;overflow:hidden;container-type:inline-size}
.ws-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:12px 16px 10px;border-bottom:1px solid var(--w-line);flex:none}
.ws-top h2{display:flex;align-items:center;gap:8px;font-size:18px;font-weight:800;line-height:1.2;flex-wrap:wrap}
.ws-top h2>svg{width:20px;height:20px;color:var(--w-acc)}
.ws-top .acts{display:flex;align-items:center;gap:6px;flex:none}
.ws-upd{display:inline-flex;align-items:center;gap:5px;font-size:12px}
.ws-upd svg{width:14px;height:14px}
.ws-quickrow{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}
@container (max-width:620px){.ws-quickrow{justify-content:flex-start}}
.ws-id{min-width:0;flex:1;display:flex;flex-direction:column;gap:6px}
.ws-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;font-size:12.5px;min-width:0}
.ws-meta>span{display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%}
.ws-meta svg{width:14px;height:14px;color:var(--w-tx2)}
.ws-meta b{font-weight:700;max-width:15rem}
.ws-tools{display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex:none}
.ws-ico.xs{width:24px;height:24px;border-radius:7px}.ws-ico.xs svg{width:13px;height:13px}
.ws-nav{display:flex;flex-wrap:wrap;gap:4px;padding:8px 12px;border-bottom:1px solid var(--w-line);background:var(--w-card);flex:none}
.ws-nav button{display:inline-flex;align-items:center;gap:7px;flex:none;height:36px;padding:0 12px;border-radius:9px;font-size:13px;font-weight:700;color:var(--w-tx2);white-space:nowrap;cursor:pointer;border:1px solid transparent}
.ws-nav button svg{width:16px;height:16px}
.ws-nav button:hover{color:var(--w-tx);background:var(--w-sel)}
.ws-nav button[aria-current=page]{background:var(--w-sel);border-color:var(--w-acc);color:var(--w-acc)}
.ws-nav button:focus-visible{outline:2px solid var(--w-acc);outline-offset:1px}
@container (max-width:760px){.ws-nav button{padding:0 9px;font-size:12.5px;gap:5px}}
@container (max-width:560px){.ws-nav{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin}}
.ws-content{flex:1;min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:14px 16px 18px}
.ws-sec{display:grid;gap:10px;grid-template-columns:minmax(0,1fr)}
/* the booking page's cards inside the panel: their wide-screen columns follow the screen, not the panel */
.ws-content [class~="xl:grid-cols-[6.5rem_minmax(0,1fr)_10rem_8rem]"]{grid-template-columns:6.5rem minmax(0,1fr) 10rem}
.ws-content [class~="hidden"][class~="xl:block"]{display:none}
/* the hotel editor (ExternalHotelHead / HotelLineCard «vxh») inside the panel: its narrow layout, no long help texts */
.ws-content .vxh{gap:14px}
.ws-content .vx-card:has(.vxh-skin)>div{padding:12px}
.ws-content .vx-card:has(.vxh-skin)>header h3{font-size:18px}
.ws-content .vxh-ban,.ws-content .vxh-hint,.ws-content .vxh-way .d{display:none}
.ws-content .vxh-h{font-size:15px;margin:0 0 8px}
.ws-content .vxh-ways{grid-template-columns:1fr 1fr;gap:8px}
.ws-content .vxh-way{min-height:0;padding:8px 10px;gap:8px}
.ws-content .vxh-way[aria-checked=true]{padding:7px 9px}
.ws-content .vxh-way .ic{width:32px;height:32px}
.ws-content .vxh-way .t{font-size:14px}
.ws-content .vxh-way .dot{width:20px;height:20px}
.ws-content .vxh-sec,.ws-content .vxh-card{padding:12px;gap:10px;border-radius:14px}
.ws-content .vxh-row,.ws-content .vxh-r1,.ws-content .vxh-r1.co,.ws-content .vxh-r2,.ws-content .vxh-r3{grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:10px}
.ws-content .vxh-bottom{grid-template-columns:1fr;gap:12px}
.ws-content .vxh-days{gap:6px}
.ws-content .vxh-day{height:32px;padding:0 12px;font-size:13px}
.ws-content .vxh-rm{grid-template-columns:1fr 1fr;padding:12px;gap:8px}
.ws-content .vxh-rm .vxh-x{justify-self:start}
.ws-content .vxh .vxh-in{height:42px}
.ws-content .vxh-ct{font-size:16px;margin-bottom:10px}
/* «شيت التسكين» of the hotel cards, drawn in «التسكين» (new-booking/rooming-dock.tsx): a room = a small card */
.ws-dock{display:grid;gap:12px;min-width:0}
.ws-dock-card{display:grid;gap:8px;min-width:0;padding:12px;border:1px solid var(--w-line);border-radius:12px;background:var(--w-bg)}
.ws-dock-title{font-size:14.5px;font-weight:800}
.ws-content [class~="xl:hidden"]{display:block}
.ws-content span[class~="xl:hidden"][class~="mt-0.5"]{display:none}
.ws-dock [class~="w-36"][class~="xl:hidden"]{width:100%}
.ws-dock [class~="hidden"][class~="md:grid"]{display:none}
.ws-dock [class~="md:grid-cols-[6.5rem_minmax(0,1fr)_10rem]"]{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.ws-dock [class~="md:grid-cols-[6.5rem_minmax(0,1fr)_10rem]"]>:first-child{grid-column:1/-1}
/* «الدفع والمالية»: KPIs, progress, main (history · schedule · supplier transfers) + side (summary · actions) */
.ws-kpis{display:grid;gap:10px;grid-template-columns:repeat(4,minmax(0,1fr))}
@container (max-width:760px){.ws-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ws-kpi{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:2px 10px;padding:10px 12px;border:1px solid var(--w-line);border-radius:12px;background:var(--w-bg);min-width:0}
.ws-kpi .ic{grid-row:span 3;display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--w-up);color:var(--w-acc)}
.ws-kpi .ic svg{width:17px;height:17px}
.ws-kpi small{color:var(--w-tx2);font-size:12px}
.ws-kpi b{font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ws-kpi .ws-badge{justify-self:start}
.ws-kpi.good b{color:var(--w-good)}.ws-kpi.good .ic{color:var(--w-good)}
.ws-kpi.bad b{color:var(--w-bad)}.ws-kpi.bad .ic{color:var(--w-bad)}
.ws-prog{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:10px 12px;border:1px solid var(--w-line);border-radius:12px;background:var(--w-bg);font-size:12.5px}
.ws-prog .bar{flex:1 1 10rem;height:8px;border-radius:999px;background:var(--w-up);overflow:hidden}
.ws-prog .bar i{display:block;height:100%;border-radius:inherit;background:var(--w-acc)}
.ws-prog b{color:var(--w-acc);font-size:14px}
.ws-fin{display:grid;gap:12px;grid-template-columns:minmax(0,1fr);grid-template-areas:"act" "main" "brk";align-items:start}
.ws-fin-main{grid-area:main;display:grid;gap:12px;min-width:0}
.ws-fin>.ws-break{grid-area:brk}.ws-fin>.ws-acts{grid-area:act}
@container (min-width:860px){.ws-fin{grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);grid-template-areas:"main brk" "main act";grid-template-rows:auto 1fr}}
@container (max-width:859px){.ws-fin .ws-acts{display:flex;flex-wrap:wrap;align-items:center}.ws-fin .ws-acts>b{width:100%}.ws-fin .ws-acts .ws-btn.line{width:auto}}
.ws-btn.pri.line{background:var(--w-acc);color:var(--w-onacc)}
.ws-tbl{display:grid;gap:8px}
.ws-tbl>header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.ws-tbl>header b{font-size:14px;font-weight:800}
.ws-tbl>header small{font-weight:400;margin-inline-start:6px}
.ws-tblwrap{overflow-x:auto}
.ws-tbl table{width:100%;border-collapse:collapse;font-size:12.5px}
.ws-tbl th{text-align:start;padding:6px;color:var(--w-tx2);font-weight:700;border-bottom:1px solid var(--w-line);white-space:nowrap}
.ws-tbl td{padding:7px 6px;border-bottom:1px solid var(--w-row);vertical-align:middle}
.ws-tbl tr:last-child td{border-bottom:0}
.ws-tbl td small{display:block;font-size:11px}
.ws-tbl td.b{font-weight:800;white-space:nowrap}
.ws-tbl td .cut{max-width:16rem}
.ws-tbl td .how{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-width:9rem}
.ws-tbl .acts{display:inline-flex;flex-wrap:wrap;gap:4px}
.ws-chip.sm{height:26px;padding:0 10px;font-size:12px}
.ws-break dl{display:grid;gap:0;margin-top:6px;font-size:12.5px}
.ws-break dl>div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--w-row)}
.ws-break dl>div:last-child{border-bottom:0}
.ws-break dl>div.sub{font-size:12px;color:var(--w-tx2);padding-inline-start:10px}
.ws-break dl>div.off{opacity:.55}
.ws-break dl>div.tot{font-weight:800;font-size:13.5px;border-top:1px solid var(--w-line)}
.ws-break dt{min-width:0}
.ws-break dd{white-space:nowrap;font-weight:700}
.ws-acts{display:grid;gap:6px}
.ws-acts>b{font-size:14px;font-weight:800;margin-bottom:2px}
/* «الفندق والإقامة» read first (HotelView.tsx) — the owner's reference */
.hv{display:grid;gap:12px;min-width:0}
.hv-head{display:grid;gap:12px;padding:14px}
.hv-row{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) auto;align-items:start;gap:12px 16px}
.hv-ttlrow{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.hv-side{display:grid;gap:12px;min-width:0}
.hv-ttl{display:inline-flex;align-items:center;gap:8px;font-size:16px;font-weight:800}
.hv-ttl svg{width:20px;height:20px;color:var(--w-acc)}
.hv-deal{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:8px}
.hv-deal span{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:42px;padding:0 14px;border:1px solid var(--w-line);border-radius:10px;font-size:13.5px;font-weight:700;color:var(--w-tx)}
.hv-deal span svg{width:17px;height:17px;color:var(--w-tx2)}
.hv-deal span.on{border-color:var(--w-acc);background:var(--w-sel);color:var(--w-acc)}
.hv-deal span.on svg{color:var(--w-onacc);background:var(--w-acc);border-radius:999px;padding:2px;width:19px;height:19px}
.hv-acts{display:inline-flex;flex-wrap:wrap;gap:6px;margin-inline-start:auto}
.hv-acts .ws-btn{height:28px;padding:0 9px;font-size:12px}
.hv-name{display:flex;flex-direction:column;gap:5px;min-width:0;align-self:start;padding-top:4px}
.hv-name b{font-size:19px;font-weight:800}
.hv-name small{display:inline-flex;align-items:center;gap:5px;color:var(--w-tx2);font-size:13px}
.hv-name small svg{width:14px;height:14px}
.hv-ph{width:min(260px,30cqi);aspect-ratio:260/92;min-height:80px;border-radius:12px;object-fit:cover}
.hv-ph.none{display:grid;place-items:center;background:var(--w-up);color:var(--w-tx2)}
@container (max-width:720px){.hv-row{grid-template-columns:minmax(0,1fr) auto}.hv-side{grid-column:1/-1}.hv-ph{width:150px}}
.hv-facts{display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))}
@container (min-width:880px){.hv-facts{grid-template-columns:repeat(6,minmax(0,1fr))}}
.hv-fact{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border:1px solid var(--w-line);border-radius:12px;background:var(--w-up);min-width:0}
.hv-fact>svg{width:22px;height:22px;color:var(--w-tx2);flex:none;stroke-width:1.6}
.hv-fact span{display:flex;flex-direction:column;align-items:center;flex:1;min-width:0;order:2}
.hv-fact>svg{order:1}
.hv-fact small{font-size:12px;color:var(--w-tx2)}
.hv-fact b{font-size:14.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.ws-tbl>header b svg{width:18px;height:18px;color:var(--w-acc);vertical-align:-4px;margin-inline-end:6px}
.hv .ws-tbl>header b{font-size:16px}
.hv .ws-tbl table{font-size:13.5px}
.hv .ws-tbl thead th{background:var(--w-up);padding:9px 10px}
.hv .ws-tbl thead th:first-child{border-start-start-radius:10px;border-end-start-radius:10px}
.hv .ws-tbl thead th:last-child{border-start-end-radius:10px;border-end-end-radius:10px}
.hv .ws-tbl td{padding:9px 10px}
.hv .ws-tbl tfoot td{background:var(--w-sel);font-size:14.5px;border-top:0}
.hv .ws-tbl tfoot td:first-child{border-start-start-radius:10px;border-end-start-radius:10px}
.hv .ws-tbl tfoot td:last-child{border-start-end-radius:10px;border-end-end-radius:10px}
.ws-tbl tfoot td{padding:7px 6px;font-weight:800;border-top:1px solid var(--w-line)}
.hv-add{justify-self:end;border-color:var(--w-acc);color:var(--w-acc)}
.hv-fold{padding:0}
.hv-fold-h{display:flex;align-items:center;gap:8px;width:100%;padding:12px 14px;text-align:start;cursor:pointer}
.hv-fold-h>svg{width:18px;height:18px;color:var(--w-acc)}
.hv-fold-h b{font-size:16px;font-weight:800}
.hv-fold-h .chev{margin-inline-start:auto;color:var(--w-tx2);transition:transform .15s}
.hv-fold.on .hv-fold-h .chev{transform:rotate(180deg)}
.hv-fold-h:focus-visible{outline:2px solid var(--w-acc);outline-offset:-2px;border-radius:12px}
.hv-fold-b{display:grid;gap:8px;padding:0 14px 14px;font-size:13px}
.hv-fold-b dl>div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--w-row)}
.hv-fold-b .ws-btn{justify-self:start}
.hv-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));border:1px solid var(--w-line);border-radius:14px;background:var(--w-bg);overflow:hidden}
.hv-sum>div{display:flex;flex-direction:column;align-items:center;gap:4px;padding:14px}
.hv-sum>div+div{border-inline-start:1px solid var(--w-line)}
.hv-sum small{display:inline-flex;align-items:center;gap:8px;color:var(--w-tx);font-size:15px;font-weight:700}
.hv-sum small svg{width:22px;height:22px;color:var(--w-acc)}
.hv-sum small.good,.hv-sum small.bad{font-size:12.5px;font-weight:600}
.hv-sum small.good{color:var(--w-good)}.hv-sum small.bad{color:var(--w-bad)}
.hv-sum b{font-size:22px;font-weight:800}
.hv-pend{border-color:color-mix(in oklab,#f59e0b 55%,var(--w-line,transparent));background:color-mix(in oklab,#f59e0b 7%,transparent);display:grid;gap:8px}
.hv-pend header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.hv-pend header b{color:#d97706}
.hv-pend .ar-list li{flex-wrap:wrap}
.hv-pend .ar-list .ar-btn{height:24px;padding:0 8px;font-size:11.5px}
.hv-pend-prob{font-size:12.5px}
.hv-cancel{display:flex;justify-content:flex-end}
.hv-cancel .ws-btn{color:#ef4444;border-color:color-mix(in oklab,#ef4444 40%,transparent)}
.hv-back{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px}
@media (max-width:767px){.hv-row{grid-template-columns:minmax(0,1fr)}.hv-ph{width:100%;height:120px}.hv-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ws-subtabs{display:flex;flex-wrap:wrap;gap:6px}
.ws-subtabs button{display:inline-flex;align-items:center;gap:6px;max-width:100%;height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-tx2);font-size:12.5px;font-weight:700;cursor:pointer}
.ws-subtabs button svg{width:15px;height:15px}
.ws-subtabs button small{font-weight:400}
.ws-subtabs button[aria-selected=true]{border-color:var(--w-acc);color:var(--w-acc);background:var(--w-sel)}
.ws-head{display:flex;align-items:center;gap:10px}
.ws-head .ic{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--w-up);color:var(--w-acc);flex:none}
.ws-head .ic svg{width:18px;height:18px}
.ws-head .tx{display:flex;flex-direction:column;flex:1;min-width:0}
.ws-head b{font-size:15.5px;font-weight:800}
.ws-head small{color:var(--w-tx2)}
.ws-card{border:1px solid var(--w-line);border-radius:12px;background:var(--w-bg);padding:10px 12px;min-width:0}
.ws-card small{color:var(--w-tx2);display:block}
.ws-card.good b{color:var(--w-good)}.ws-card.bad b{color:var(--w-bad)}
.ws-hotel{display:flex;align-items:center;gap:12px}
.ws-hotel .ph{width:132px;height:84px;border-radius:10px;object-fit:cover;flex:none}
.ws-hotel .ph.none{display:grid;place-items:center;background:var(--w-up);color:var(--w-tx2)}
.ws-hotel .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.ws-hotel .tx b{font-size:16px;font-weight:800}
.ws-hotel small{display:flex;align-items:center;gap:4px}
.ws-hotel small svg{width:13px;height:13px}
.ws-facts{display:grid;gap:10px;grid-template-columns:repeat(5,minmax(0,1fr))}
@container (max-width:680px){.ws-facts{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container (max-width:420px){.ws-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ws-fact{display:flex;flex-direction:column;gap:2px}
.ws-fact svg{width:16px;height:16px;color:var(--w-acc)}
.ws-fact b{font-size:14px}
.ws-money{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))}
.ws-money b{font-size:17px;font-weight:800}
.ws-kv{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;padding:10px 12px;border:1px solid var(--w-line);border-radius:12px;font-size:13px}
.ws-kv dt{color:var(--w-tx2)}
.ws-kv dd{font-weight:700;min-width:0}
.ws-kv .ws-badge{justify-self:start}
.ws-list>b{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:13.5px}
.ws-list ul{display:grid}
.ws-list li{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--w-row);font-size:13px}
.ws-list li:last-child{border-bottom:0}
.ws-list li .tx{flex:1;min-width:0;display:flex;flex-direction:column}
.ws-list li .acts{display:inline-flex;gap:6px}
.ws-rooms table,.ws-break table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:6px}
.ws-rooms th,.ws-break th{text-align:start;padding:5px 6px;color:var(--w-tx2);font-weight:700;border-bottom:1px solid var(--w-line)}
.ws-rooms td,.ws-break td{padding:6px;border-bottom:1px solid var(--w-row)}
.ws-break td small{display:block}
.ws-break tr.off td{opacity:.55}
.ws-break tfoot td{font-weight:800;border-bottom:0}
.ws-miss{color:var(--w-wait);font-weight:700}
.ws-cust{display:flex;align-items:center;gap:10px}
.ws-cust .ic{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;background:var(--w-up);color:var(--w-acc)}
.ws-cust .tx{flex:1;min-width:0;display:flex;flex-direction:column}
.ws-link{color:var(--w-acc)}
.ws-note{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--w-tx2)}
.ws-note svg{width:14px;height:14px}
.ws-log ol{display:grid;gap:2px;margin-top:6px}
.ws-log li{display:flex;gap:10px;padding:6px 0;font-size:13px;border-bottom:1px solid var(--w-row)}
.ws-log li:last-child{border-bottom:0}
.ws-log .dot{width:8px;height:8px;border-radius:50%;background:var(--w-acc);margin-top:7px;flex:none}
.ws-log .tx{display:flex;flex-direction:column;min-width:0}
.ws-foot{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-top:1px solid var(--w-line);font-size:12.5px}
.ws-foot .acts{display:flex;gap:8px}
.ws-dirty{color:var(--w-wait);font-weight:700}
/* under 1024: the panel over the page */
@media (max-width:1023px){
.ws-panelwrap{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.45);display:flex;justify-content:flex-start}
.ws-panel{width:min(100%,900px);height:100dvh;min-height:0;border-radius:0}
}
@media (max-width:767px){
.vxws{padding:8px;border-radius:0}
.ws-pagehead h1{font-size:21px}
.ws-pagehead .acts{width:100%}.ws-pagehead .acts>*{flex:1 1 calc(50% - 8px)}
.ws-sel{flex:1 1 calc(50% - 8px);min-width:0}
.ws-table thead{display:none}
.ws-table,.ws-table tbody{display:block}
.ws-table tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 10px;padding:10px 12px;border-bottom:1px solid var(--w-row)}
.ws-table td{height:auto;padding:0;border:0;white-space:normal;min-width:0}
.ws-table td:first-child{display:none}
.ws-table td[data-label]::before{content:attr(data-label) ": ";color:var(--w-tx2);font-size:11px;font-weight:400}
.ws-table td[data-label] .block{display:inline}
.ws-table td.nm{max-width:none}
.ws-table td.c-act{grid-column:1/-1;width:auto;padding-top:6px}
.ws-table .ws-act .lbl{display:inline}
.ws-top{padding:10px 12px}.ws-top .lbl{display:none}
.ws-content{padding:12px}
.ws-hotel{flex-wrap:wrap}.ws-hotel .ph{width:100%;height:120px}
}
`;
