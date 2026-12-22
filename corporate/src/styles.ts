// The corporate site's look, after the owner's reference (dark navy / teal sidebar, turquoise accents, light page,
// rounded hotel cards). Every rule is scoped under .ltc so the same CSS can be injected in the system's preview.
export const CSS = `
.ltc{--navy:#032433;--navy2:#0b3447;--teal:#0e8c84;--teal2:#19c9ae;--tealSoft:#e3f6f2;--bg:#f2f6f7;--card:#fff;
  --ink:#0f2b36;--muted:#62777f;--line:#dce6e9;--gold:#f6a821;--radius:16px;
  font-family:"Cairo","Readex Pro",system-ui,sans-serif;color:var(--ink);background:var(--bg);line-height:1.5;
  -webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.ltc *,.ltc *::before,.ltc *::after{box-sizing:border-box}
.ltc a{color:inherit;text-decoration:none}
.ltc button{font:inherit;cursor:pointer}
.ltc input,.ltc select,.ltc textarea{font:inherit;color:inherit}
.ltc .num{font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}
.ltc-layout{display:grid;grid-template-columns:262px minmax(0,1fr);min-height:100vh}

/* sidebar */
.ltc-side{position:sticky;top:0;height:100vh;height:100dvh;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding:13px 12px;
  color:#e6f2f3;background:linear-gradient(180deg,#012434 0%,#05293a 55%,#0e3449 100%);overflow-x:hidden;scrollbar-width:none}
.ltc-side::-webkit-scrollbar{display:none}
.ltc-side::after{content:"";position:absolute;inset:auto -40px -30px auto;width:220px;height:220px;opacity:.07;pointer-events:none;
  background:radial-gradient(circle at 40% 40%,#19c9ae,transparent 60%)}
.ltc-brand{direction:ltr;text-align:left;display:flex;align-items:center;gap:9px;padding:0 4px 2px}
.ltc-brand img{width:48px;height:48px;object-fit:contain}
.ltc-brand img.logo{width:48px;height:48px;border-radius:50%;object-fit:cover;background:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.18)}
.ltc-brand b{display:block;font-size:20px;line-height:1.05;font-weight:700;letter-spacing:.2px;font-family:"Cairo",sans-serif}
.ltc-brand b+span{display:block;font-size:20px;line-height:1.05;font-weight:400}
.ltc-brand small{display:block;margin-top:3px;font-size:11px;opacity:.85}
.ltc-nav{display:flex;flex-direction:column;gap:6px}
.ltc-nav a,.ltc-nav button{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;border:0;
  background:none;color:#dcebed;font-size:16px;font-weight:600;text-align:start;transition:background .15s}
.ltc-nav a:hover,.ltc-nav button:hover{background:rgba(255,255,255,.06)}
.ltc-nav .on{background:linear-gradient(90deg,#11a08f,#1bb59c);color:#fff;box-shadow:0 6px 18px rgba(25,201,174,.25)}
.ltc-side-contacts{display:grid;gap:7px;flex-shrink:0}
.ltc-help{border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:0 8px;
  background:rgba(255,255,255,.03);position:relative;z-index:1}
.ltc-help summary{min-height:34px;display:flex;gap:6px;align-items:center;font-size:13px;font-weight:800;cursor:pointer;list-style:none}
.ltc-help summary::-webkit-details-marker{display:none}
.ltc-contact-chevron{margin-inline-start:auto;flex-shrink:0}
.ltc-help[open] .ltc-contact-chevron{transform:rotate(180deg)}
.ltc-help a:hover{text-decoration:underline}
.ltc-people{padding:3px 0;border-top:1px solid rgba(255,255,255,.12)}
.ltc-people small{display:block;font-size:11px;font-weight:800;color:#7fdccb}
.ltc-people a{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:0 3px;
  padding:3px 0;font-size:11px;line-height:1.35}
.ltc-people a+a{border-top:1px solid rgba(255,255,255,.07)}
.ltc-people a .num{font-weight:800;font-size:11px;white-space:nowrap}
.ltc-people a .ltc-specialty{grid-column:1/-1;font-size:10px;color:#b7dbdf}
.ltc-support-email{display:flex;align-items:center;gap:5px;padding:4px 0;font-size:11px;overflow-wrap:anywhere}

/* hero */
.ltc-main{min-width:0}
.ltc-hero{position:relative;min-height:330px;padding:22px 32px 26px;color:#fff;background-size:cover;background-position:center 60%;
  isolation:isolate}
.ltc-hero::before{content:"";position:absolute;inset:0;z-index:-1;
  background:linear-gradient(90deg,rgba(3,26,40,.25) 0%,rgba(3,30,46,.55) 55%,rgba(3,30,46,.82) 100%),
             linear-gradient(180deg,rgba(2,22,34,.55) 0%,rgba(2,22,34,0) 40%,rgba(2,22,34,.35) 100%)}
[dir=ltr] .ltc-hero::before{background:linear-gradient(270deg,rgba(3,26,40,.25) 0%,rgba(3,30,46,.55) 55%,rgba(3,30,46,.82) 100%),
             linear-gradient(180deg,rgba(2,22,34,.55) 0%,rgba(2,22,34,0) 40%,rgba(2,22,34,.35) 100%)}
.ltc-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.ltc-hello{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600}
.ltc-pill{display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,.35);background:rgba(3,30,46,.45);
  backdrop-filter:blur(6px);color:#fff;border-radius:12px;padding:8px 14px;font-weight:600}
.ltc-hero h1{margin:26px 0 6px;font-size:clamp(26px,3.3vw,42px);font-weight:800;line-height:1.2}
.ltc-hero p.sub{margin:0;font-size:clamp(15px,1.4vw,19px);opacity:.92}
.ltc-place{position:absolute;inset-inline-end:34px;top:96px;text-align:start;display:flex;gap:8px;align-items:center}
.ltc-place b{display:block;font-size:30px;line-height:1.1}
.ltc-place span{font-size:15px;opacity:.9}
.ltc-dests{display:flex;gap:10px;margin-top:22px;overflow-x:auto;padding-bottom:4px;scrollbar-width:none}
.ltc-dests button{flex:0 0 auto;min-width:126px;height:88px;border-radius:14px;border:1px solid rgba(255,255,255,.28);
  background:rgba(4,40,58,.55);backdrop-filter:blur(8px);color:#fff;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:6px;font-size:16px;font-weight:600;transition:all .15s}
.ltc-dests button:hover{background:rgba(6,56,78,.7);border-color:#75d7d1}
.ltc-dests button.on{border-color:#9cf6ee;background:rgba(3,44,59,.9);
  box-shadow:inset 0 0 0 1px #9cf6ee,inset 0 0 12px rgba(25,201,174,.35)}
.ltc-dests button:focus-visible{outline:2px solid #fff;outline-offset:-4px}
.ltc-destination-art{display:block;flex:none;width:58px;height:58px;background-size:300% 200%;background-repeat:no-repeat}
.ltc-dests button:has(.ltc-destination-art){gap:0}

/* PDF export */
.ltc-export{display:flex;align-items:flex-start;flex-direction:column;gap:6px;margin-top:14px}
.ltc-export-error{color:#fff;background:#80312c;border-radius:6px;padding:4px 8px;margin:0;font-size:13px}
.ltc-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:46px;padding:0 20px;border-radius:12px;
  border:1px solid transparent;font-weight:700;font-size:15px;white-space:nowrap}
.ltc-btn.primary{background:linear-gradient(180deg,#14806f,#0d6d60);color:#fff}
.ltc-btn.primary:hover{filter:brightness(1.07)}
.ltc-btn.ghost{background:#fff;border-color:#b8d8d2;color:#0d6d60}
.ltc-btn.ghost:hover{background:var(--tealSoft)}
.ltc-btn.sm{height:38px;padding:0 14px;font-size:14px;border-radius:10px}
.ltc-btn[disabled]{opacity:.55;cursor:not-allowed}

/* results */
.ltc-body{padding:26px 28px 40px}
.ltc-bar{margin-bottom:14px}
.ltc-bar h2{margin:0;font-size:20px;font-weight:800}
.ltc-note{font-size:13px;color:var(--muted);margin:-6px 0 12px}
.ltc-card{display:grid;grid-template-columns:clamp(120px, 16vw, 240px) minmax(160px,.65fr) minmax(0,1.6fr);gap:18px;align-items:center;background:var(--card);
  border:1px solid var(--line);border-radius:var(--radius);padding:10px;margin-bottom:14px;box-shadow:0 2px 10px rgba(6,40,56,.04)}
.ltc-card .pic{position:relative;height:134px;border-radius:12px;overflow:hidden;background:#d9e6e9}
.ltc-card .pic img{width:100%;height:100%;object-fit:cover;display:block}
.ltc-card-gallery .ltc-pic-arrow{position:absolute;z-index:1;inset-block-start:43%;transform:translateY(-50%);
  display:grid;place-items:center;width:29px;height:33px;padding:0;border:1px solid rgba(255,255,255,.55);
  border-radius:8px;color:#fff;background:rgba(3,36,51,.82)}
.ltc-pic-arrow.prev{inset-inline-start:4px}
.ltc-pic-arrow.next{inset-inline-end:4px}
.ltc-pic-thumbs{position:absolute;inset-inline:0;bottom:0;display:flex;justify-content:center;gap:4px;
  padding:5px 3px 4px;background:linear-gradient(transparent,rgba(3,36,51,.92))}
.ltc-card-gallery .ltc-pic-thumbs button{width:28px;height:28px;flex-shrink:0;padding:0;overflow:hidden;border-radius:3px;
  border:1px solid rgba(255,255,255,.65);background:var(--navy)}
.ltc-pic-thumbs button[aria-pressed=true]{border:2px solid #fff;box-shadow:0 0 0 1px var(--teal2)}
.ltc-card-gallery button:focus-visible{outline:2px solid #fff;outline-offset:-3px}
.ltc-card h3{margin:0;font-size:20px;font-weight:800;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}
.ltc-stars{color:var(--gold);letter-spacing:2px;font-size:16px}
.ltc-meal{display:inline-block;margin-top:8px;border-radius:999px;padding:3px 12px;font-size:13px;font-weight:700;
  background:#e2f6e9;color:#14834a}
.ltc-meal.hb{background:#e5f0fb;color:#1f5fa6}
.ltc-amen{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:12px;padding:8px 12px;border-radius:10px;background:#f4f8f9;
  font-size:12.5px;color:#3d5560}
.ltc-amen span{display:inline-flex;gap:6px;align-items:center}
.ltc-prices{display:flex;flex-direction:column;align-items:stretch;gap:6px}
.ltc-span{align-self:center;display:inline-flex;gap:6px;align-items:center;border:1px solid var(--line);border-radius:10px;
  padding:4px 10px;font-size:13px;font-weight:600;background:#fff}
.ltc-grid{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(88px,1fr);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.ltc-grid div{text-align:center;padding:6px 10px 8px;border-inline-start:1px solid var(--line)}
.ltc-grid div:first-child{border-inline-start:0}
.ltc-grid small{display:block;font-size:12px;font-weight:700;color:#4b6470;border-bottom:1px solid var(--line);padding-bottom:4px;margin:0 -10px 6px}
.ltc-grid b{display:block;font-size:22px;color:#11806f;font-weight:800;line-height:1.1}
.ltc-grid em{display:block;font-style:normal;font-size:12px;color:var(--muted)}
.ltc-card-info,.ltc-card-rates{min-width:0}
.ltc-card-location{display:flex;align-items:center;gap:5px;margin-top:4px;font-size:13px;color:var(--muted)}
.ltc-actions{margin-top:8px}
.ltc-periods{border:1px solid var(--line);border-radius:10px;overflow:hidden}
.ltc-periods-scroll{max-height:172px;overflow:auto;overscroll-behavior-y:contain}
.ltc-periods-scroll:focus-visible{outline:2px solid #0d6d60;outline-offset:2px}
.ltc-periods table{width:100%;border-spacing:0;font-size:13px;text-align:center}
.ltc-periods thead th{position:sticky;top:0;background:#f4f8f9;color:#3d5560;font-weight:800;z-index:1}
.ltc-periods th,.ltc-periods td{padding:5px 8px;border-inline-start:1px solid var(--line)}
.ltc-periods tr>:first-child{border-inline-start:0}
.ltc-periods tbody tr>*{border-top:1px solid var(--line)}
.ltc-periods .ltc-period-note td{background:#f4f8f9;color:var(--ink);text-align:start;padding:4px 8px;
  font-size:11px;font-weight:400;white-space:pre-line;overflow-wrap:anywhere}
.ltc-period-note strong{color:var(--teal);margin-inline-end:3px}
.ltc-periods tbody th{font-size:12px;font-weight:600}
.ltc-periods tbody td{color:#0d6d60;font-size:15px;font-weight:800;white-space:nowrap}
.ltc-periods small{color:var(--muted);font-size:11px;font-weight:600}
.ltc-periods tbody small{display:block}
.ltc-periods abbr{text-decoration:none}
.ltc-period-date{display:block}
.ltc-period-date time{white-space:nowrap}
.ltc-period-hint{margin:4px 0 0;color:var(--muted);font-size:11px}
.ltc-empty{background:#fff;border:1px dashed var(--line);border-radius:var(--radius);padding:40px;text-align:center;color:var(--muted)}

/* hotel page */
.ltc-hp{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:22px;align-items:start}
/* a long row of thumbnails must scroll inside its column, never widen the page (Android Chrome zooms out to fit it) */
.ltc-hp>*{min-width:0}
.ltc-gal{position:relative;border-radius:16px;overflow:hidden;background:#d9e6e9;aspect-ratio:16/10}
.ltc-gal img{width:100%;height:100%;object-fit:cover;display:block}
.ltc-gal .nav{position:absolute;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;border:0;
  background:rgba(255,255,255,.9);display:grid;place-items:center;box-shadow:0 2px 8px rgba(0,0,0,.2)}
.ltc-gal .prev{inset-inline-start:12px}.ltc-gal .next{inset-inline-end:12px}
.ltc-thumbs{display:flex;gap:8px;margin-top:8px;overflow-x:auto}
.ltc-thumbs button{flex:0 0 92px;height:60px;padding:0;border:2px solid transparent;border-radius:8px;overflow:hidden;background:none;opacity:.75}
.ltc-thumbs button.on{border-color:var(--teal2);opacity:1}
.ltc-thumbs img{width:100%;height:100%;object-fit:cover}
.ltc-hp h1{margin:0;font-size:30px;font-weight:800}
.ltc-loc{display:flex;gap:6px;align-items:center;color:#3d5560;margin-top:8px;font-size:15px}
.ltc-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:14px}
.ltc-chips>span{display:flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:10px;padding:8px 12px;
  font-size:13.5px;background:#fff}
.ltc-tabs{display:flex;border-bottom:1px solid var(--line);margin:24px 0 0;overflow-x:auto}
.ltc-tabs button{flex:1;min-width:max-content;padding:12px 16px;border:0;background:none;font-weight:700;color:#4b6470;
  border-bottom:3px solid transparent}
.ltc-tabs button.on{color:#0d6d60;border-bottom-color:var(--teal2)}
.ltc-table{width:100%;border-collapse:separate;border-spacing:0;margin-top:14px;border:1px solid var(--line);border-radius:12px;overflow:hidden;
  background:#fff;font-size:14.5px}
.ltc-table th{background:#0b3447;color:#fff;padding:10px;font-weight:700}
.ltc-table th small{display:block;font-weight:500;opacity:.85}
.ltc-table td{padding:12px 10px;border-top:1px solid var(--line);text-align:center;vertical-align:middle}
.ltc-table td.p{font-weight:800;font-size:17px;color:#0f2b36}
.ltc-table tr.cur td{background:#f3fbf9}
.ltc-table tr.alt td{background:#fff8ec}
.ltc-table .room{display:block;font-size:12px;color:var(--muted)}
.ltc-prose{white-space:pre-line;line-height:1.9;font-size:15px}
.ltc-box{border:1px solid var(--line);border-radius:14px;background:#fff;padding:16px;margin-top:14px}
.ltc-box h3{margin:0 0 6px;font-size:16px}
.ltc-foot{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
.ltc-back{display:inline-flex;gap:6px;align-items:center;color:#0d6d60;font-weight:700;margin-bottom:14px}
.ltc-ph-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;margin-top:14px}
.ltc-ph-grid img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px}

[dir=ltr] .ltc .flip{transform:scaleX(-1)}

.ltc-mobile-brand,.ltc-card-gallery .ltc-thumb-extra,.ltc-mobile-notes{display:none}
.ltc-table td.ltc-desktop-notes{text-align:start;font-size:13px}

/* responsive */
.ltc-menu{display:none}
@media (max-width:1280px){.ltc-card{grid-template-columns:132px minmax(150px,.65fr) minmax(0,1.6fr);gap:12px}}
@media (min-width:1025px) and (max-width:1140px){
  .ltc-card{grid-template-columns:132px minmax(0,1fr)}.ltc-card-rates{grid-column:1/-1}}
@media (max-width:1024px){.ltc-layout{grid-template-columns:minmax(0,1fr)}
  .ltc-side{position:fixed;inset-block:0;inset-inline-start:0;width:280px;z-index:50;transform:translateX(105%);transition:transform .2s}
  [dir=ltr] .ltc-side{transform:translateX(-105%)}
  .ltc-side.open{transform:none!important;box-shadow:0 0 0 100vmax rgba(0,0,0,.45)}
  .ltc-menu{display:grid;place-items:center;width:42px;height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.35);
    background:rgba(3,30,46,.45);color:#fff}
  .ltc-hp{grid-template-columns:minmax(0,1fr)}
  .ltc-place{position:static;margin-top:14px}}
@media (max-width:720px){
  .ltc-hero{padding:8px 10px 10px;min-height:0}
  .ltc-hero.ltc-detail-top{padding:8px 10px!important}
  .ltc-top{min-height:36px}
  .ltc-mobile-brand{display:block;width:34px;height:34px;border-radius:50%;object-fit:cover}
  .ltc-top .ltc-hello,.ltc-hero p.sub,.ltc-hero .ltc-place{display:none}
  .ltc-top .ltc-menu,.ltc-top .ltc-pill{min-height:36px;height:36px}
  .ltc-hero h1{margin:8px 0 7px;text-align:center;font-size:21px}
  .ltc-dests{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:0;overflow:visible;padding-bottom:3px}
  .ltc-dests button{min-width:0;height:34px;flex-direction:row;gap:4px;padding:0 4px;border-radius:8px;
    background:linear-gradient(#244f61,#102f42);box-shadow:0 2px 0 #071f2e;font-size:11px;line-height:1.1}
  .ltc-dests button svg{width:14px;height:14px;flex-shrink:0}
  .ltc-dests button.on{background:linear-gradient(#148f81,#0d615e);box-shadow:inset 0 0 0 1px #9cf6ee}
  .ltc-destination-art{width:28px;height:28px}
  .ltc-dests button:has(.ltc-destination-art){gap:2px}
  .ltc-export{align-items:center;margin-top:7px}
  .ltc-export .ltc-btn{height:32px;font-size:12px;padding:0 12px}
  .ltc-body{padding:8px 8px 24px}
  .ltc-bar{margin-bottom:6px}.ltc-bar h2{font-size:14px}
  .ltc-card{position:relative;grid-template-columns:minmax(0,1fr);gap:4px;padding:5px;margin-bottom:7px;border-radius:11px}
  .ltc-card .pic{height:clamp(116px,37vw,145px);border-radius:8px;grid-row:1}
  .ltc-card-info{display:contents}
  .ltc-card-identity{position:absolute;inset:5px 5px auto;z-index:2;border-radius:8px 8px 0 0;padding:5px 7px 12px;
    background:linear-gradient(rgba(2,27,40,.96),rgba(2,27,40,.55) 66%,transparent);color:#fff;pointer-events:none}
  .ltc-card h3{font-size:15px;gap:2px 6px;line-height:1.25}
  .ltc-card .ltc-stars{font-size:11px;letter-spacing:1px}
  .ltc-card-location{display:inline-flex;color:#fff;font-size:10px;margin:2px 0 0}
  .ltc-card-location svg{width:11px;height:11px}
  .ltc-card-identity .ltc-meal{margin:2px 6px 0;padding:1px 5px;font-size:9px}
  .ltc-card-gallery .ltc-pic-arrow{inset-block-start:57%;width:26px;height:27px}
  .ltc-card-gallery .ltc-pic-thumbs{justify-content:flex-start;overflow-x:auto;scrollbar-width:none;padding:3px 5px;gap:4px}
  .ltc-card-gallery .ltc-thumb-extra{display:block}
  .ltc-card-gallery .ltc-pic-thumbs button{width:27px;height:27px}
  .ltc-card-rates{grid-row:2;min-width:0}
  .ltc-periods table{table-layout:fixed;font-size:11px}
  .ltc-periods thead th:first-child{width:39%}
  .ltc-periods th,.ltc-periods td{padding:2px}
  .ltc-periods tbody th,.ltc-periods tbody td{font-size:11px}
  .ltc-periods small{font-size:9px;overflow-wrap:anywhere}
  .ltc-card .ltc-actions{grid-row:3;margin:0}
  .ltc-card .ltc-actions .ltc-btn{width:100%;height:27px;min-height:27px;font-size:11px}
  .ltc-back{margin-bottom:7px;font-size:12px}
  .ltc-hp{gap:8px}
  .ltc-hp h1{font-size:22px}
  .ltc-gal{aspect-ratio:16/9;border-radius:10px}
  .ltc-thumbs{gap:4px;margin-top:4px}
  .ltc-thumbs button{flex-basis:44px;height:44px}
  .ltc-tabs{margin-top:10px;overflow:visible}
  .ltc-tabs button{flex:1 1 0;min-width:0;padding:6px 2px;white-space:normal;font-size:11px}
  .ltc-chips{grid-template-columns:1fr}
  .ltc-table{font-size:11px;table-layout:fixed;margin-top:6px}
  .ltc-table th:first-child{width:36%}
  .ltc-table td,.ltc-table th{padding:4px 2px;overflow-wrap:anywhere}
  .ltc-table td.p{font-size:12px}
  .ltc-table .room{font-size:10px}
  .ltc-table .ltc-desktop-notes{display:none}
  .ltc-mobile-notes{display:block;text-align:start;margin-top:4px}
  .ltc-mobile-notes summary{cursor:pointer;color:#0d6d60;font-weight:700}
}
@media print{.ltc-side,.ltc-hero,.ltc-foot,.ltc-back,.ltc-tabs,.ltc-thumbs,.ltc-gal .nav{display:none!important}
  .ltc-layout{display:block}.ltc{background:#fff}}
`;
