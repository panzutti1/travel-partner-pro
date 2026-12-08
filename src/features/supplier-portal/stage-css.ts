// The portal's chapters after the first screen (owner 2026-12-08: the «Stratum» prompt — «بعد الهيرو … على الشمال
// ملخص الحساب، الحجوزات، المدفوعات، التعليقات … كل واحدة صفحة لوحدها … شفاف ولايق مع الباك جراوند»). Same frame,
// hairlines, chamfers, rail, pills, dock, timings and easings as the prompt, measured in its 1280×800 unit `--u`;
// labels in Chakra Petch (Latin) / Readex Pro — the system's own Arabic face. The data panels are dark glass over the scene.
export const STAGE_POSTER =
  "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/b5f79c5a-2ebd-41ef-865e-24c660ac98bd.png";
const CF = "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/";
/** one clip per chapter (the prompt's own; the ones that come back to their first frame, so they loop clean) */
export const STAGE_CLIPS = {
  vision: `${CF}hf_20260928_024808_abbfad57-4496-4906-9abc-49f0d153d287.mp4`,
  craftsmanship: `${CF}hf_20260928_071544_17524fe8-2f07-4fbc-8a55-47518532df6f.mp4`,
  origin: `${CF}hf_20260928_031433_64aea4c7-c53b-4e13-a1fc-bd73673b4fa5.mp4`,
} as const;

export const STAGE_CSS = `
.vxst{--u:clamp(0.68px, min(100vw / 1280, 100vh / 800), 1.72px);--u:clamp(0.68px, min(100vw / 1280, 100dvh / 800), 1.72px);--t:var(--u);
  --line:rgba(255,255,255,.13);--cream:#e8d1cb;--ink:#15131b;--hair:max(1px, calc(1 * var(--u)));
  --e-mask:cubic-bezier(.16,1,.3,1);--e-line:cubic-bezier(.65,0,.35,1);--e-soft:cubic-bezier(.22,.61,.36,1);
  --lab:'Chakra Petch','Readex Pro Variable',sans-serif;--body:'Inter','Readex Pro Variable',-apple-system,'Helvetica Neue',Arial,sans-serif;
  position:relative;width:var(--vw,100vw);height:400vh;height:400dvh;margin-inline:calc(50% - var(--vw,100vw) / 2);overflow:clip;background:#04070d;color:#fff;
  font-family:var(--body);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:geometricPrecision}
.vxst *{box-sizing:border-box}
/* desktop: the stage is four screens tall and its picture stays pinned while each screen of scroll is a chapter */
.vxst .st-pin{position:sticky;top:0;height:100vh;height:100dvh;overflow:hidden}
:where(.vxst button){font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
.vxst .st-par{position:absolute;inset:0;will-change:transform;
  transform:translate3d(calc((var(--q,0) - .5) * -5%),calc(var(--sp,0) * -34%),0) scale(calc(1.06 + var(--sp,0) * .14 + var(--q,0) * .05))}
.vxst .st-bg{position:absolute;inset:0;background-size:cover;background-position:50% 50%;background-repeat:no-repeat;will-change:transform;
  transform-origin:50% 50%;backface-visibility:hidden}
.vxst .st-bg video{position:absolute;left:50%;top:50%;display:block;width:max(100vw, 177.78vh);height:max(100vh, 56.25vw);
  transform:translate(-45.5%,-50%) scale(1.1);opacity:0;transition:opacity .9s ease}
.vxst .st-bg video.on{opacity:1}
.vxst .st-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(4,7,13,.25),rgba(4,7,13,.15) 40%,rgba(4,7,13,.45))}
.vxst .st-seam{position:absolute;left:0;right:0;top:0;height:42%;pointer-events:none;
  background:linear-gradient(180deg,#080a19 0%,rgba(8,10,25,.7) 30%,rgba(8,10,25,0) 100%);opacity:calc(.35 + max(var(--sp,0),0) * 1.3)}
.vxst .st-frame{transform:translate3d(0,calc(max(var(--sp,0),0) * 90px),0)}
.vxpp .ap:has(+ .vxst){margin-bottom:0}
.vxpp .wrap:has(> .vxst){padding-bottom:0}
/* frame */
.vxst .st-frame{position:absolute;left:calc(30*var(--u));top:calc(30*var(--u));right:calc(30*var(--u));bottom:calc(31*var(--u))}
.vxst .ln{position:absolute;background:var(--line)}
.vxst .ln-t{left:calc(26*var(--u));right:calc(26*var(--u));top:0;height:var(--hair)}
.vxst .ln-b{left:calc(26*var(--u));right:calc(26*var(--u));bottom:0;height:var(--hair)}
.vxst .ln-l{top:calc(26*var(--u));bottom:calc(26*var(--u));left:0;width:var(--hair)}
.vxst .ln-r{top:calc(26*var(--u));bottom:calc(26*var(--u));right:0;width:var(--hair)}
.vxst .cn{position:absolute;width:calc(26*var(--u));height:calc(26*var(--u))}
.vxst .cn-tl{left:0;top:0;background:linear-gradient(to bottom right,transparent calc(50% - .65px),var(--line) calc(50% - .65px),var(--line) calc(50% + .65px),transparent calc(50% + .65px))}
.vxst .cn-br{right:0;bottom:0;background:linear-gradient(to bottom right,transparent calc(50% - .65px),var(--line) calc(50% - .65px),var(--line) calc(50% + .65px),transparent calc(50% + .65px))}
.vxst .cn-tr{right:0;top:0;background:linear-gradient(to bottom left,transparent calc(50% - .65px),var(--line) calc(50% - .65px),var(--line) calc(50% + .65px),transparent calc(50% + .65px))}
.vxst .cn-bl{left:0;bottom:0;background:linear-gradient(to bottom left,transparent calc(50% - .65px),var(--line) calc(50% - .65px),var(--line) calc(50% + .65px),transparent calc(50% + .65px))}
/* labels */
.vxst .lbl{font-family:var(--lab);font-weight:700;font-size:calc(10*var(--t));line-height:1;white-space:nowrap}
.vxst .tx{display:inline-block;white-space:pre}
/* masthead */
.vxst .st-logo{position:absolute;left:calc(24*var(--t));top:calc(22*var(--t));height:calc(19*var(--t));display:flex;align-items:center;gap:calc(8*var(--t));
  text-decoration:none;color:#fff}
.vxst .st-logo img{height:100%;width:auto;display:block}
.vxst .st-logo b{font-family:var(--lab);font-weight:700;font-size:calc(15*var(--t));letter-spacing:calc(2*var(--t));text-transform:uppercase}
.vxst .st-mast{position:absolute;right:calc(11*var(--t));top:calc(12*var(--t));height:calc(41*var(--t));display:flex;align-items:center;gap:calc(10*var(--t))}
.vxst .st-pill{height:calc(41*var(--t));display:flex;align-items:center;text-decoration:none;position:relative}
.vxst .st-enter{padding:0 calc(19*var(--t)) 0 calc(21*var(--t));background:rgba(255,250,246,.05);
  -webkit-backdrop-filter:blur(calc(12*var(--t)));backdrop-filter:blur(calc(12*var(--t)));transition:background .3s ease;color:rgba(255,255,255,.93)}
.vxst .st-enter:hover{background:rgba(255,250,246,.075)}
.vxst .st-enter svg{width:calc(7*var(--t));height:calc(11*var(--t));fill:#f4f7ff;margin-inline-end:calc(7*var(--t))}
.vxst .st-menu{padding:0 calc(24*var(--t)) 0 calc(21*var(--t));background:var(--cream);color:var(--ink);
  clip-path:polygon(0 0, calc(100% - 15*var(--t)) 0, 100% calc(15*var(--t)), 100% 100%, 0 100%)}
.vxst .st-menu svg{width:calc(10*var(--t));height:calc(10*var(--t));fill:var(--ink);margin-inline-end:calc(7*var(--t))}
.vxst .st-menu:disabled{opacity:.6}
/* index rail (always on the physical left) */
.vxst .st-index{position:absolute;left:calc(10.5*var(--t));top:50%;transform:translateY(calc(-50% + 1.5*var(--t)));list-style:none;margin:0;padding:0;
  direction:ltr;z-index:3}
.vxst .st-index li{height:calc(26.6*var(--t));display:flex;align-items:center;position:relative}
.vxst .st-index button{font-family:var(--lab);font-weight:700;font-size:calc(10.5*var(--t));line-height:1;letter-spacing:calc(1.3*var(--t));white-space:nowrap;
  color:rgba(232,238,250,.42);text-shadow:0 1px 8px rgba(0,0,0,.35);transition:color .3s ease;direction:rtl}
.vxst .st-index button:hover,.vxst .st-index .on button{color:#e6eaf5}
.vxst .st-index .on::before{content:"";position:absolute;left:calc(-13.5*var(--t));top:50%;width:calc(6*var(--t));height:calc(7*var(--t));
  transform:translateY(-50%);background:#fff}
[dir=rtl] .vxst .st-index button{letter-spacing:0;font-size:calc(12*var(--t))}
/* chapter body */
.vxst .st-body{position:absolute;left:calc(150*var(--t));right:calc(60*var(--t));top:calc(66*var(--t));bottom:calc(64*var(--t));
  display:flex;flex-direction:column;align-items:center;text-align:center}
.vxst .st-head{margin:0;font-weight:700;font-size:calc(31.5*var(--t));line-height:calc(38*var(--t));letter-spacing:calc(1.53*var(--t));
  color:#fff;text-transform:uppercase}
[dir=rtl] .vxst .st-head{letter-spacing:0;font-family:'Readex Pro Variable',var(--body)}
.vxst .st-head .hrow{display:block;overflow:hidden}
.vxst .st-head .hrise{display:block;transition:transform .5s var(--e-mask)}
.vxst .st-blurb{margin:calc(10*var(--t)) 0 0;font-weight:400;font-size:calc(11.5*var(--t));line-height:calc(19.7*var(--t));color:rgba(224,232,245,.72);
  max-width:calc(560*var(--t));transition:opacity .4s ease, transform .4s ease}
.vxst .st-panel{margin-top:calc(16*var(--t));width:100%;max-width:calc(1000*var(--t));flex:1;min-height:0;position:relative;text-align:start;
  transition:opacity .4s ease, transform .4s ease}
.vxst .st-glass{position:absolute;inset:0;background:rgba(9,13,22,.52);-webkit-backdrop-filter:blur(calc(16*var(--t)));backdrop-filter:blur(calc(16*var(--t)));
  clip-path:polygon(calc(3*var(--t)) 0, calc(100% - 14*var(--t)) 0, 100% calc(14*var(--t)), 100% calc(100% - 3*var(--t)), calc(100% - 3*var(--t)) 100%,
    calc(14*var(--t)) 100%, 0 calc(100% - 14*var(--t)), 0 calc(3*var(--t)))}
.vxst .st-edge{position:absolute;inset:0;width:100%!important;height:100%!important;overflow:visible;pointer-events:none}
.vxst .st-edge path{fill:none;stroke:rgba(255,255,255,.13);stroke-width:1}
.vxst .st-scroll{position:absolute;inset:0;overflow:auto;padding:calc(18*var(--t)) calc(20*var(--t));scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
.vxst.swapping .hrise{transform:translateY(112%)}
.vxst.swapping .st-blurb,.vxst.swapping .st-panel{opacity:0;transform:translateY(calc(7*var(--t)))}
/* summary figures */
.vxst .st-sum{display:grid;grid-template-columns:1.2fr 1fr;gap:calc(14*var(--t))}
.vxst .st-cells{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line);border-inline-start:1px solid var(--line)}
.vxst .st-cell{padding:calc(14*var(--t)) calc(16*var(--t));border-bottom:1px solid var(--line);border-inline-end:1px solid var(--line);display:flex;flex-direction:column;gap:calc(6*var(--t))}
.vxst .st-cell .k{font-family:var(--lab);font-weight:700;font-size:calc(11*var(--t));color:rgba(232,238,250,.55);letter-spacing:.04em}
[dir=rtl] .vxst .st-cell .k{letter-spacing:0;font-size:calc(12*var(--t))}
.vxst .st-cell .v{font-family:'Chakra Petch','Inter',sans-serif;font-weight:700;font-size:calc(20*var(--t));font-variant-numeric:tabular-nums;white-space:nowrap}
.vxst .st-cell .v small{font-size:.55em;opacity:.6;margin-inline-start:.3em}
.vxst .st-cell.big{grid-column:1 / -1;background:rgba(232,209,203,.08)}
.vxst .st-cell.big .v{font-size:calc(34*var(--t))}
.vxst .st-cell .c{font-size:calc(11.5*var(--t));color:var(--cream);font-weight:600}
.vxst .st-cell.good .v{color:#9fe0b5}
.vxst .st-cell.owe .v,.vxst .st-cell.owe .c{color:#ffc29a}
.vxst .st-cell.big.good .c{color:#9fe0b5}.vxst .st-cell.bad .v{color:#f3a99b}
.vxst .st-cap{font-family:var(--lab);font-weight:700;font-size:calc(11*var(--t));color:rgba(232,238,250,.55);margin:0 0 calc(8*var(--t))}
/* dock */
.vxst .st-dock{position:absolute;left:0;right:0;bottom:0;height:calc(47*var(--t))}
.vxst .st-dock .rule{position:absolute;left:0;right:0;top:0;height:var(--hair);background:var(--line)}
.vxst .st-dock .div{position:absolute;top:0;bottom:0;width:var(--hair);background:rgba(255,255,255,.21)}
.vxst .st-dock .div-l{left:calc(150*var(--t))}.vxst .st-dock .div-r{right:calc(150*var(--t))}
.vxst .st-dock button{position:absolute;top:0;bottom:0;display:flex;align-items:center;gap:calc(10*var(--t));color:rgba(255,255,255,.82);transition:color .3s ease}
.vxst .st-dock button:hover{color:#fff}
.vxst .st-dock .d-a{left:calc(26*var(--t))}
.vxst .st-dock .d-b{left:50%;transform:translateX(-50%)}
.vxst .st-dock .d-c{right:calc(24*var(--t))}
.vxst .st-dock svg{flex:none;fill:currentColor}
.vxst a:focus-visible,.vxst button:focus-visible{outline:calc(1.5*var(--t)) solid #e8d1cb;outline-offset:calc(3*var(--t))}
/* entrance (once, when the stage first comes into view) */
@keyframes st-drawX{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes st-drawY{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes st-fadeIn{from{opacity:0}to{opacity:1}}
@keyframes st-maskUp{from{transform:translateY(112%)}to{transform:translateY(0)}}
@keyframes st-settle{from{opacity:0;transform:translateY(calc(7*var(--t)))}to{opacity:1;transform:none}}
@keyframes st-markIn{from{transform:translateY(-50%) scaleX(0)}to{transform:translateY(-50%) scaleX(1)}}
@keyframes st-settleC{from{opacity:0;transform:translate(-50%,calc(7*var(--t)))}to{opacity:1;transform:translateX(-50%)}}
.vxst:not(.seen) .st-frame,.vxst:not(.seen) .st-body{visibility:hidden}
.vxst.anim .ln-t{transform-origin:left center;animation:st-drawX .5s var(--e-line) .04s both}
.vxst.anim .ln-l{transform-origin:center top;animation:st-drawY .5s var(--e-line) .04s both}
.vxst.anim .ln-b{transform-origin:right center;animation:st-drawX .5s var(--e-line) .2s both}
.vxst.anim .ln-r{transform-origin:center bottom;animation:st-drawY .5s var(--e-line) .2s both}
.vxst.anim .cn{animation:st-fadeIn .3s linear .55s both}
.vxst.anim .st-logo{animation:st-settle .8s var(--e-mask) .16s both}
.vxst.anim .st-enter{animation:st-settle .56s var(--e-soft) .3s both}
.vxst.anim .st-menu{animation:st-settle .56s var(--e-soft) .36s both}
.vxst.anim .hrow:first-child .hrise{animation:st-maskUp .9s var(--e-mask) .42s both}
.vxst.anim .hrow+.hrow .hrise{animation:st-maskUp .9s var(--e-mask) .52s both}
.vxst.anim .st-index{animation:st-fadeIn .45s linear .6s both}
.vxst.anim .st-index .on::before{animation:st-markIn .42s var(--e-soft) .64s both}
.vxst.anim .st-blurb{animation:st-settle .72s var(--e-soft) .7s both}
.vxst.anim .st-panel{animation:st-settle .62s var(--e-soft) .86s both}
.vxst.anim .st-dock .rule{transform-origin:left center;animation:st-drawX .52s var(--e-line) .92s both}
.vxst.anim .st-dock .div{transform-origin:center top;animation:st-drawY .36s var(--e-line) 1.06s both}
.vxst.anim .d-a{animation:st-settle .52s var(--e-soft) .96s both}
.vxst.anim .d-b{animation:st-settleC .52s var(--e-soft) 1.02s both}
.vxst.anim .d-c{animation:st-settle .52s var(--e-soft) 1.08s both}
@media (prefers-reduced-motion:reduce){.vxst *{transition:none!important;animation:none!important}.vxst .st-bg video{display:none}}

/* ---------- the data inside the glass: dark, transparent ---------- */
.vxpp .vxst .filters input,.vxpp .vxst .filters select,.vxpp .vxst .about select,.vxpp .vxst .about input{background:rgba(255,255,255,.06);border:1px solid var(--line);
  color:#e9eef7;border-radius:0}
.vxpp .vxst .filters select option,.vxpp .vxst .about select option{color:#111}
.vxpp .vxst .search{background:rgba(255,255,255,.06);border:1px solid var(--line);border-radius:0}
.vxpp .vxst .search input{border:0;background:none}
.vxpp .vxst .search svg,.vxpp .vxst .dt{color:rgba(232,238,250,.6)}
.vxpp .vxst input[type=date]{color-scheme:dark}
.vxpp .vxst .btn.tiny{background:rgba(255,255,255,.06);border:1px solid var(--line);color:#e9eef7;border-radius:0}
.vxpp .vxst .tbl-wrap{border:1px solid var(--line);border-radius:0;background:transparent}
.vxpp .vxst .tbl{background:transparent;color:#e9eef7}
.vxpp .vxst .tbl th{background:rgba(232,209,203,.1);color:#e6eaf5;font-family:var(--lab);font-size:11px;letter-spacing:.04em;border-bottom:1px solid var(--line)}
.vxpp .vxst .tbl td{border-top:1px solid rgba(255,255,255,.08)}
.vxpp .vxst .tbl tbody tr:hover td{background:rgba(255,255,255,.04)}
.vxpp .vxst .tbl tr.under td{color:#e8d1cb}
.vxpp .vxst .tbl tfoot td{background:var(--cream);color:var(--ink)}
.vxpp .vxst .refbtn{color:#fff;font-family:'Chakra Petch','Inter',sans-serif}
.vxpp .vxst .muted{color:rgba(232,238,250,.55)}
.vxpp .vxst .amber{color:#f6c56b!important}
.vxpp .vxst .red{color:#f3a99b!important}
.vxpp .vxst .b-paid{background:rgba(159,224,181,.15);color:#9fe0b5}
.vxpp .vxst .b-open{background:rgba(246,197,107,.15);color:#f6c56b}
.vxpp .vxst .chip-pay{background:rgba(159,224,181,.15);color:#9fe0b5}
.vxpp .vxst .chip-disc{background:rgba(246,197,107,.15);color:#f6c56b}
.vxpp .vxst .chip-set{background:rgba(180,165,255,.16);color:#cfc6ff}
.vxpp .vxst .ask{color:rgba(232,238,250,.55)}.vxpp .vxst .ask:hover{color:#fff}
.vxpp .vxst .empty,.vxpp .vxst .pager{color:rgba(232,238,250,.6)}
.vxpp .vxst .recon{background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:0}
.vxpp .vxst .recon h4{color:#fff;font-family:var(--lab)}
.vxpp .vxst .rl{border-bottom:1px dashed rgba(255,255,255,.12);color:#e9eef7}
.vxpp .vxst .rl.close{border-radius:0}
.vxpp .vxst .rl.close.he{background:rgba(159,224,181,.14);color:#9fe0b5}
.vxpp .vxst .rl.close.we{background:rgba(243,169,155,.14);color:#f3a99b}
.vxpp .vxst .cmts .list{max-height:none}
.vxpp .vxst .cm{background:rgba(255,255,255,.05);border:1px solid var(--line);border-radius:0;color:#e9eef7}
.vxpp .vxst .cm-head b{color:#fff}.vxpp .vxst .cm-head small{color:rgba(232,238,250,.55)}
.vxpp .vxst .av{background:rgba(232,209,203,.14);color:var(--cream)}
.vxpp .vxst .rp{border-inline-start-color:var(--cream)}
.vxpp .vxst .rp.staff .av{background:var(--cream);color:var(--ink)}
.vxpp .vxst .cm-about{color:var(--cream)}
.vxpp .vxst .cm-files span{background:rgba(255,255,255,.08)}
.vxpp .vxst .link{color:var(--cream)}
.vxpp .vxst .compose textarea,.vxpp .vxst .compose .name{background:rgba(255,255,255,.06);border:1px solid var(--line);color:#fff;border-radius:0}
.vxpp .vxst .compose textarea::placeholder,.vxpp .vxst .compose .name::placeholder,.vxpp .vxst .search input::placeholder{color:rgba(232,238,250,.45)}
.vxpp .vxst .about,.vxpp .vxst .replying{color:rgba(232,238,250,.6)}
.vxpp .vxst .btn.primary{background:var(--cream);color:var(--ink);border-radius:0;box-shadow:none;
  clip-path:polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%)}
.vxpp .vxst .btn.ghost{background:rgba(255,255,255,.06);border:1px solid var(--line);color:#fff;border-radius:0}
.vxpp .vxst .bcard,.vxpp .vxst .pcard{background:rgba(255,255,255,.05);border:1px solid var(--line);border-radius:0;color:#e9eef7}
.vxpp .vxst .bcard.tot{background:var(--cream);color:var(--ink)}
.vxpp .vxst .bc-money{border-top-color:rgba(255,255,255,.12)}
.vxpp .vxst .bc-under{color:var(--cream)}

.vxst .st-sum>div{min-width:0}
.vxst .st-cells{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.vxst .st-cell{min-width:0}
.vxst .st-sum>div{min-width:0}
.vxst .st-cells{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.vxst .st-cell{min-width:0}
/* ---------- tablet / phone ---------- */
@media (max-width:1152px){
  .vxst{--u:clamp(.8px, min(100vw / 1280, 100dvh / 800), 1.1px);--t:max(var(--u), clamp(.9px, calc(.9px + (1152px - 100vw) * .00042), 1.12px))}
  .vxst .st-body{left:calc(140*var(--t));right:calc(30*var(--t))}
  .vxst .st-sum{grid-template-columns:1fr}
}
@media (max-width:767px){
  /* phones too (owner 2026-12-08: «لما بعمل سكرول بايديا ما بيروحش على الصفحة اللي بعديها»): pinned, four screens of
     swipe = the four chapters; a long panel scrolls inside first, then the page goes on */
  .vxst{height:400svh;--u:clamp(.62px, min(100vw / 500, 100svh / 820), 1.1px);--t:clamp(1.06px, calc(100vw / 489), 1.12px)}
  .vxst .st-pin{height:100svh}
  .vxst .st-bg video{width:max(100vw, 177.78svh);height:max(100svh, 56.25vw)}
  .vxst .st-frame{left:calc(14*var(--u));right:calc(14*var(--u));top:calc(14*var(--u));bottom:calc(14*var(--u))}
  .vxst .st-logo{left:calc(14*var(--t));top:calc(18*var(--t))}
  .vxst .st-mast{right:calc(8*var(--t));top:calc(10*var(--t))}
  .vxst .st-mast .st-enter{display:none}
  .vxst .st-index{left:0;right:0;top:calc(62*var(--t));transform:none;display:flex;justify-content:center;gap:calc(14*var(--t));
    overflow-x:auto;padding:0 calc(12*var(--t));direction:rtl;scrollbar-width:none}
  [dir=ltr] .vxst .st-index{direction:ltr}
  .vxst .st-index li{height:calc(30*var(--t));flex:none;padding-inline-start:calc(11*var(--t))}
  .vxst .st-index .on::before{left:auto;inset-inline-start:0}
  .vxst .st-index button{color:rgba(232,238,250,.5);font-size:calc(12*var(--t))}
  .vxst .st-body{left:calc(10*var(--t));right:calc(10*var(--t));top:calc(100*var(--t));bottom:calc(52*var(--t))}
  .vxst .st-head{font-size:clamp(20px,6.4vw,28px);line-height:1.25}
  .vxst .st-blurb{font-size:12px;line-height:1.6;margin-top:6px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .vxst .st-panel{margin-top:10px}
  .vxst .st-scroll{padding:12px;overscroll-behavior:auto}
  .vxst .st-sum{gap:12px}
  .vxst .st-cell{padding:10px 12px}
  .vxst .st-cell .v{font-size:17px;white-space:normal}
  .vxst .st-cell.big .v{font-size:26px}
  .vxst .st-dock .div{display:none}
  .vxst .st-dock .d-b{display:none}
}
@media (max-width:767px) and (max-height:640px){ .vxst .st-blurb{display:none} }
}
`;
